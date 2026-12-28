// Mehrere verknüpfte Termine auf einmal ändern: einmal fragen, der Reihe nach schreiben, eine
// Meldung, ein «Rückgängig» für alle.
import { useEffect, useState } from 'preact/hooks'
import type { Item, ItemChanges, ItemDraft, NotifyOption } from '../../core/calendar/types'
import type { Slot } from '../../core/find-time/slots'
import { bookDrafts, type GroupStep, groupSteps, sameItem } from '../../core/linked/linked'
import type { Draft } from '../../core/panel/draft'
import {
  type AskedStep,
  groupQuestion,
  type Operation,
  undoChanges,
  wasNotified,
  writeOptions,
} from '../../core/write/question'
import { errorText, useActions } from '../actions'
import { t, useApp } from '../app-context'

type Undo = () => Promise<unknown>
/** Schreibt einen Termin und liefert, was ihn wieder zurücknimmt */
type Step = (options: NotifyOption) => Promise<Undo>

/** Die Gruppen zu diesen Kennungen; was noch gelesen wird, fehlt */
export function useLinkedGroups(linkIds: string[]): ReadonlyMap<string, Item[]> {
  const { store } = useApp()
  const [groups, setGroups] = useState<ReadonlyMap<string, Item[]>>(new Map())
  const wanted = [...new Set(linkIds)].join('\n')
  // Der Speicher liest eine Gruppe erst wieder, wenn sich ein Termin geändert hat
  useEffect(() => {
    if (!wanted) return
    let isCurrent = true
    const ids = wanted.split('\n')
    Promise.all(ids.map((id) => store.linked(id)))
      .then((read) => {
        if (isCurrent) setGroups(new Map(ids.map((id, index) => [id, read[index] ?? []])))
      })
      .catch((error: unknown) => {
        console.error('[Linus-Kalender] Verknüpfte Termine nicht gelesen', error)
      })
    return () => {
      isCurrent = false
    }
  }, [store, store.version, wanted])
  return groups
}

/** Die Kennung der Gruppe. Bei einer Einladung gehört sie dem Organisator, nicht dem User. */
export const ownLinkId = (item: Item | null): string | null =>
  item && !item.isInvitation ? (item.linkId ?? null) : null

export function useLinkedActions() {
  const { store } = useApp()
  const { ask, toast } = useActions()

  /** Nimmt alles zurück, das Letzte zuerst */
  const undoAll = async (undos: Undo[]) => {
    try {
      for (const undo of undos.toReversed()) await undo()
    } catch (error) {
      toast(t('linkedUndoFailed', errorText(error)), { isError: true })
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
    const question = groupQuestion(asked, operation)
    const answer = question ? await ask(question) : {}
    if (!answer) return false
    const options = writeOptions(question, answer)
    const undos: Undo[] = []
    const isNotified = wasNotified(question, answer)
    const undoable = () =>
      isNotified || undos.length === 0 ? {} : { undo: () => void undoAll(undos) }
    try {
      for (const step of steps) undos.push(await step(options))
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

  const changing =
    ({ item, changes, calendarId }: GroupStep): Step =>
    async (options) => {
      if (calendarId) {
        const moved = await store.move(item, { calendarId }, changes, options)
        return () => store.bringBack(item, moved)
      }
      const all = item.recurrenceId === null ? options : { ...options, scope: 'all' as const }
      const saved = await store.modify(item, changes, all)
      const undo = undoChanges(item, changes, saved, all)
      return () => store.modify(undo.item, undo.changes, undo.options)
    }
  const removing =
    (item: Item): Step =>
    async (options) => {
      await store.remove(item, options)
      return () => store.bringBack(item)
    }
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

  return {
    /**
     * Bucht die Vorschläge als provisorische Termine: alle oder keinen.
     * @param preview Der Termin, wie er aussehen wird: für die Frage nach den Einladungen
     * @returns die Kennung der Gruppe; `null`: abgebrochen oder gescheitert
     */
    async book(entry: ItemDraft, preview: Item, slots: Slot[]): Promise<string | null> {
      const linkId = crypto.randomUUID()
      const question = groupQuestion(
        slots.map(() => inCalendar(preview)),
        'create',
      )
      const answer = question ? await ask(question) : {}
      if (!answer) return null
      try {
        const added = await store.addAll(
          bookDrafts(entry, slots, linkId),
          writeOptions(question, answer),
        )
        const message = added.length === 1 ? t('bookDoneOne') : t('bookDoneMany', added.length)
        if (wasNotified(question, answer)) toast(message + t('toastNotified'))
        else {
          toast(message, {
            undo: () => void undoAll(added.map((item) => () => store.remove(item))),
          })
        }
        return linkId
      } catch (error) {
        toast(t('bookFailed', errorText(error)), { isError: true })
        return null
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

    remove: (items: Item[]) =>
      runAll(
        items.map(removing),
        'delete',
        items.map((item) => inCalendar(item)),
        items.length === 1
          ? t('toastDeleted', items[0]?.title ?? '')
          : t('linkedDeletedAll', items.length),
      ),

    /** Bucht einen definitiv und löscht die anderen. Zuerst das Buchen: Scheitert es, bleiben alle. */
    keepOnly(kept: Item, group: Item[]) {
      const others = group.filter((item) => !sameItem(item, kept))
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
