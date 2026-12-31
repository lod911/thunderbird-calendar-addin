// Mehrere verknüpfte Termine auf einmal ändern: einmal fragen, der Reihe nach schreiben, eine
// Meldung, ein «Rückgängig» für alle.
import { useEffect, useState } from 'preact/hooks'
import type { Item, ItemChanges, ItemDraft, NotifyOption } from '../../core/calendar/types'
import type { Slot } from '../../core/find-time/slots'
import { bookDrafts, type GroupStep, groupSteps, othersOf } from '../../core/linked/linked'
import type { Draft } from '../../core/panel/draft'
import { rowKey } from '../../core/store/calendar-store'
import {
  type AskedStep,
  groupQuestion,
  linkedQuestion,
  type Operation,
  undoChanges,
  wasNotified,
  writeOptions,
} from '../../core/write/question'
import { errorText, useActions } from '../actions'
import { t, useApp } from '../app-context'

type Undo = () => Promise<unknown>
interface Written {
  undo: Undo
  /** Der Termin danach: Beim Umziehen hat er eine neue Kennung */
  saved?: Item
}
interface Step {
  item: Item
  /** Beginnt sofort zu schreiben */
  run(options: NotifyOption): Promise<Written>
}

/** Die Gruppe zu dieser Kennung; leer, solange sie gelesen wird */
export function useLinkedGroup(linkId: string | null): Item[] {
  const { store } = useApp()
  const [read, setRead] = useState<{ linkId: string; group: Item[] } | null>(null)
  // Der Speicher liest eine Gruppe erst wieder, wenn sich ein Termin geändert hat
  useEffect(() => {
    if (!linkId) return
    let isCurrent = true
    store
      .linked(linkId)
      .then((group) => {
        if (isCurrent) setRead({ linkId, group })
      })
      .catch((error: unknown) => {
        console.error('[Linus-Kalender] Verknüpfte Termine nicht gelesen', error)
      })
    return () => {
      isCurrent = false
    }
  }, [store, store.version, linkId])
  return read && read.linkId === linkId ? read.group : []
}

/** Die Kennung der Gruppe. Bei einer Einladung gehört sie dem Organisator, nicht dem User. */
export const ownLinkId = (item: Item | null): string | null =>
  item && !item.isInvitation ? (item.linkId ?? null) : null

export function useLinkedActions() {
  const { store } = useApp()
  const { ask, toast, trackWrites, remove } = useActions()

  /** Nimmt alles zurück, das Letzte zuerst */
  const undoAll = async (undos: Undo[], about: string[]) => {
    try {
      for (const undo of undos.toReversed()) await undo()
    } catch (error) {
      toast(t('linkedUndoFailed', errorText(error)), { about, isError: true })
    }
  }

  /**
   * Beim ersten Fehler ist Schluss: Was schon gespeichert ist, bleibt, und die Meldung nennt die
   * Zahl. Nach einer Mitteilung an Eingeladene gibt es kein «Rückgängig» (V66).
   */
  const runAll = async (
    steps: Step[],
    operation: Operation,
    asked: AskedStep[],
    message: string,
  ): Promise<boolean> => {
    const writes = trackWrites(steps.map(({ item }) => item))
    const question = groupQuestion(asked, operation)
    const answer = question ? await ask(question) : {}
    if (!answer) return false
    const options = writeOptions(question, answer)
    const undos: Undo[] = []
    const about = steps.map(({ item }) => rowKey(item))
    const isNotified = wasNotified(question, answer)
    const undoable = () => ({
      about,
      writes,
      ...(!isNotified && undos.length > 0 && { undo: () => void undoAll(undos, about) }),
    })
    try {
      for (const step of steps) {
        const { undo, saved } = await writes.run([rowKey(step.item)], () => step.run(options))
        undos.push(undo)
        if (!saved) continue
        about.push(rowKey(saved))
        writes.follow(rowKey(saved))
      }
    } catch (error) {
      toast(t('linkedPartly', undos.length, steps.length, errorText(error)), {
        isError: true,
        ...undoable(),
      })
      return false
    }
    toast(message + (isNotified ? t('toastNotified') : ''), undoable())
    return true
  }

  const changing = ({ item, changes, calendarId }: GroupStep): Step => ({
    item,
    async run(options) {
      if (calendarId) {
        const moved = await store.move(item, { calendarId }, changes, options)
        return { undo: () => store.bringBack(item, moved), saved: moved }
      }
      const all = item.recurrenceId === null ? options : { ...options, scope: 'all' as const }
      const saved = await store.modify(item, changes, all)
      const undo = undoChanges(item, changes, saved, all)
      return { undo: () => store.modify(undo.item, undo.changes, undo.options), saved }
    },
  })
  const removing = (item: Item): Step => ({
    item,
    async run(options) {
      await store.remove(item, options)
      return { undo: () => store.bringBack(item) }
    },
  })
  const inCalendar = (
    item: Item,
    changes?: ItemChanges,
    calendarId?: string | null,
  ): AskedStep => ({
    item,
    calendar: store.calendar(calendarId ?? item.calendarId),
    ...(changes && { changes }),
  })
  const changeAll = (steps: GroupStep[], message: string) =>
    runAll(
      steps.map(changing),
      'change',
      steps.map(({ item, changes, calendarId }) => inCalendar(item, changes, calendarId)),
      message,
    )
  const setAll = (items: Item[], changes: ItemChanges, message: string) =>
    changeAll(
      items.map((item) => ({ item, changes, calendarId: null })),
      message,
    )

  const removeAll = (items: Item[]) =>
    runAll(
      items.map(removing),
      'delete',
      items.map((item) => inCalendar(item)),
      items.length === 1
        ? t('toastDeleted', items[0]?.title ?? '')
        : t('linkedDeletedAll', items.length),
    )

  return {
    /**
     * Bucht die Vorschläge als provisorische Termine: alle oder keinen.
     * @param preview Der Termin, wie er aussehen wird: für die Frage nach den Einladungen
     * @param operation Schlüssel des Vorgangs: Gelingt er nach einem Fehler, geht der Fehler
     * @returns `false`: abgebrochen oder gescheitert
     */
    async book(
      entry: ItemDraft,
      preview: Item,
      slots: Slot[],
      operation: string,
    ): Promise<boolean> {
      const question = groupQuestion(
        slots.map(() => inCalendar(preview)),
        'create',
      )
      const answer = question ? await ask(question) : {}
      if (!answer) return false
      const writes = trackWrites([])
      try {
        const added = await store.addAll(
          bookDrafts(entry, slots, crypto.randomUUID()),
          writeOptions(question, answer),
        )
        const message = added.length === 1 ? t('bookDoneOne') : t('bookDoneMany', added.length)
        const about = [operation, ...added.map(rowKey)]
        // Thunderbird zeigt die ersten Termine schon, während es die weiteren anlegt
        for (const item of added) writes.follow(rowKey(item))
        if (wasNotified(question, answer)) toast(message + t('toastNotified'), { about })
        else {
          const undos = added.map((item) => () => store.remove(item))
          toast(message, { about, writes, undo: () => void undoAll(undos, about) })
        }
        return true
      } catch (error) {
        toast(t('bookFailed', errorText(error)), { about: [operation], isError: true })
        return false
      }
    },

    /** «Alle verknüpften»: überträgt die Angaben im Feld auf die ganze Gruppe */
    saveAll: (draft: Draft, group: Item[]) =>
      changeAll(groupSteps(draft, group), t('linkedSaved', group.length)),

    confirm(items: Item[]) {
      const open = items.filter(({ isProvisional }) => isProvisional)
      const message =
        open.length === 1
          ? t('linkedConfirmed', open[0]?.title ?? '')
          : t('linkedConfirmedAll', open.length)
      return setAll(open, { isProvisional: false }, message)
    },

    unlink: (items: Item[]) =>
      setAll(
        items,
        { linkId: null },
        items.length === 1
          ? t('linkedUnlinked', items[0]?.title ?? '')
          : t('linkedUnlinkedAll', items.length),
      ),

    /** Löschen in der Lasche: Der Umfang ist gewählt */
    remove: removeAll,

    /**
     * Löschen überall sonst: Gehören andere Termine dazu, wählt der User «Nur dieser» oder «Alle
     * verknüpften» (E35). Ohne die Gruppe liesse sich nicht fragen; dann bleibt alles stehen.
     */
    async removeAsked(item: Item): Promise<boolean> {
      const linkId = ownLinkId(item)
      if (!linkId) return remove(item)
      let group: Item[]
      try {
        group = await store.linked(linkId)
      } catch (error) {
        toast(t('linkedReadFailed', errorText(error)), { about: [rowKey(item)], isError: true })
        return false
      }
      const others = othersOf(item, group)
      if (others.length === 0) return remove(item)
      const answer = await ask(linkedQuestion(item, others, 'delete'))
      if (!answer) return false
      return answer.allLinked ? removeAll(group) : remove(item)
    },

    /** Bucht einen definitiv und löscht die anderen. Zuerst das Buchen: Scheitert es, bleiben alle. */
    keepOnly(kept: Item, group: Item[]) {
      const others = othersOf(kept, group)
      return runAll(
        [
          changing({ item: kept, changes: { isProvisional: false }, calendarId: null }),
          ...others.map(removing),
        ],
        'keep',
        others.map((item) => inCalendar(item)),
        t('linkedKept', kept.title),
      )
    },
  }
}
