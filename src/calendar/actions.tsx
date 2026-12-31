// Was der User am Kalender ändert: fragen, wenn nötig, speichern, melden, rückgängig machen.
import { type ComponentChildren, createContext, Fragment } from 'preact'
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { endsWaiting } from '../core/assign/assign'
import type { Item, ItemChanges, ItemDraft, MoveTarget, WriteOptions } from '../core/calendar/types'
import {
  type OwnWrites,
  WriteLog,
  withAdded,
  withoutOvertaken,
  withoutUndo,
} from '../core/feedback/about'
import type { ExcerptLevel } from '../core/mail/excerpt'
import { rowKey } from '../core/store/calendar-store'
import { itemKey } from '../core/view-cache/view-cache'
import {
  type Answer,
  impliedScope,
  type Question,
  questionFor,
  undoChanges,
  wasNotified,
  writeOptions,
} from '../core/write/question'
import { t, useApp } from './app-context'
import { AskDialog } from './feedback/AskDialog'
import { type ToastAction, type ToastKeep, ToastStack, type ToastState } from './feedback/Toast'
import { ExcerptDialog } from './panel/MailParts'

export interface ToastOptions {
  /**
   * Schlüssel der Einträge (`rowKey`) und Vorgänge, von denen die Meldung handelt: Eine spätere
   * Aktion daran nimmt ihr «Rückgängig», eine spätere Meldung dazu ersetzt einen Fehler.
   */
  about?: string[]
  /** Was die Aktion geschrieben hat: Hat eine andere es inzwischen berührt, entfällt `undo` */
  writes?: OwnWrites | undefined
  undo?: () => void
  /** Ein zweiter Knopf, etwa «Im Kalender zeigen» */
  more?: ToastAction | undefined
  isError?: boolean
  /** Die Meldung bleibt stehen; `more` ist ihr eigener Knopf */
  keep?: ToastKeep
}

/** Wie eine Änderung geschrieben wird, nachdem die Rückfrage beantwortet ist */
export interface Prepared {
  options: WriteOptions
  /** Eine Mitteilung geht hinaus: Dann lässt sich die Änderung nicht still zurücknehmen */
  isNotified: boolean
}

export interface Moved {
  item: Item
  toastId: number
}

const changesTime = (changes: ItemChanges): boolean =>
  'startMs' in changes || 'endMs' in changes || 'isAllDay' in changes

export interface Actions {
  /** Ein Eintrag, der schon am neuen Ort steht, während noch gefragt wird */
  pending: Item | null
  isToastShown: boolean
  /** Der zuletzt verschobene Eintrag und die Meldung dazu */
  moved: Moved | null
  /**
   * Zeigt eine Meldung über den vorhandenen.
   * @returns Ihre Kennung, für `extendToast` und `dismissToast`
   */
  toast(message: string, options?: ToastOptions): number
  /** Vor dem ersten Schreiben einer Aktion aufzurufen, die «Rückgängig» anbietet */
  trackWrites(items: Item[]): OwnWrites
  /** Entfernt eine Meldung, wenn sie noch zu sehen ist; `onDiscard` wird dabei nicht gerufen */
  dismissToast(id: number): void
  /** Ergänzt eine Meldung, wenn sie noch zu sehen ist; ihre Zeit beginnt von vorn */
  extendToast(id: number, extra: Pick<ToastState, 'list' | 'more'>): void
  /** Führt den Wortlaut nach; die Meldung bleibt an ihrer Stelle und wird nicht vorgelesen */
  rewordToast(id: number, message: string): void
  ask(question: Question): Promise<Answer | null>
  /** Fragt, was von der Mail in diesem Kalender gespeichert wird; `null`: abgebrochen */
  askExcerpt(calendarName: string): Promise<ExcerptLevel | null>
  /** Eine der beiden Rückfragen ist offen */
  isAsking: boolean
  /**
   * Der erste Teil von `change`: fragt, wenn die Änderung eine Rückfrage braucht (Serie,
   * Mitteilung an Eingeladene). `null`: Der User hat abgebrochen.
   */
  prepare(item: Item, changes: ItemChanges): Promise<Prepared | null>
  /** Der letzte Teil von `change`: meldet die gespeicherte Änderung, wenn möglich mit «Rückgängig» */
  report(item: Item, changes: ItemChanges, saved: Item, prepared: Prepared, message: string): number
  /**
   * Ändert den Eintrag.
   * @returns Der gespeicherte Stand; `null`: abgebrochen oder gescheitert
   */
  change(item: Item, changes: ItemChanges, message: string): Promise<Item | null>
  /**
   * Hakt eine Aufgabe ab oder öffnet sie wieder.
   * @param writes Wenn der Aufrufer danach selbst eine Meldung mit «Rückgängig» zeigt
   * @returns Die Kennung der Meldung dazu; `null`: abgebrochen oder gescheitert
   */
  toggleDone(task: Item, writes?: OwnWrites): Promise<number | null>
  /**
   * Legt einen Eintrag an.
   * @param preview Der Eintrag, wie er aussehen wird: für die Frage nach der Einladung
   * @param more Ein zweiter Knopf in der Meldung zum gespeicherten Eintrag
   * @param operation Schlüssel des Vorgangs: Gelingt er nach einem Fehler, geht der Fehler
   * @returns Der angelegte Eintrag; `null`: abgebrochen oder gescheitert
   */
  create(
    draft: ItemDraft,
    preview: Item,
    message: Describe,
    more?: (saved: Item) => ToastAction,
    operation?: string,
  ): Promise<Item | null>
  remove(item: Item): Promise<boolean>
  /**
   * Bringt den Eintrag in einen anderen Kalender, in die andere Art oder beides.
   * @returns Der Eintrag am neuen Ort; `null`: abgebrochen oder gescheitert
   */
  move(
    item: Item,
    target: MoveTarget,
    changes: ItemChanges,
    message: Describe,
  ): Promise<Item | null>
}

/** Die Meldung zum gespeicherten Eintrag */
export type Describe = (saved: Item) => string

const ActionsContext = createContext<Actions | null>(null)

export function useActions(): Actions {
  const actions = useContext(ActionsContext)
  if (!actions) throw new Error('ActionsContext fehlt')
  return actions
}

/** Schlüssel des Eintrags, der gestrichelt am neuen Ort steht */
export const usePendingKey = (): string | null => {
  const pending = useContext(ActionsContext)?.pending
  return pending ? itemKey(pending) : null
}

export const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

export function ActionsProvider({ children }: { children: ComponentChildren }) {
  const { store, settings } = useApp()
  /** Die neueste zuerst */
  const [toasts, setToasts] = useState<ToastState[]>([])
  const [pending, setPending] = useState<Item | null>(null)
  const [moved, setMoved] = useState<Moved | null>(null)
  /** Die offene Rückfrage; es gibt immer höchstens eine */
  const [dialog, setDialog] = useState<{ key: number; content: ComponentChildren } | null>(null)
  const isAsking = dialog !== null
  const dialogs = useRef(0)
  /** Bricht die offene Rückfrage ab; nach einer Antwort ohne Wirkung */
  const cancelDialog = useRef(() => {})
  const sequence = useRef(0)
  const [log] = useState(() => new WriteLog())

  const toast = useCallback((message: string, options: ToastOptions = {}) => {
    sequence.current += 1
    const added = withoutOvertaken<ToastState>(
      {
        id: sequence.current,
        message,
        about: options.about ?? [],
        isError: options.isError ?? false,
        undo: options.undo,
        more: options.more,
        keep: options.keep,
      },
      options.writes?.overtaken() ?? [],
    )
    setToasts((shown) => withAdded(shown, added))
    return added.id
  }, [])

  const trackWrites = useCallback((items: Item[]) => log.track(items.map(rowKey)), [log])

  useEffect(
    () =>
      store.onWrite((keys) => {
        log.note(keys)
        setToasts((shown) => withoutUndo(shown, keys))
      }),
    [store, log],
  )

  const dismissToast = useCallback(
    (id: number) => setToasts((shown) => shown.filter((entry) => entry.id !== id)),
    [],
  )

  const changeToast = useCallback(
    (id: number, changes: Partial<ToastState>) =>
      setToasts((shown) =>
        shown.map((entry) => (entry.id === id ? { ...entry, ...changes } : entry)),
      ),
    [],
  )
  const extendToast: Actions['extendToast'] = changeToast
  const rewordToast = useCallback(
    (id: number, message: string) => changeToast(id, { message, isQuiet: true }),
    [changeToast],
  )
  /** Gleich nach der Meldung zum gespeicherten Eintrag aufzurufen */
  const noteMoved = useCallback((item: Item) => setMoved({ item, toastId: sequence.current }), [])

  /** Verdrängt die neue Rückfrage eine offene, gilt diese als abgebrochen */
  const showDialog = useCallback(
    <T,>(render: (onAnswer: (answer: T | null) => void) => ComponentChildren) =>
      new Promise<T | null>((resolve) => {
        cancelDialog.current()
        cancelDialog.current = () => resolve(null)
        dialogs.current += 1
        const key = dialogs.current
        const content = render((answer) => {
          setDialog((shown) => (shown?.key === key ? null : shown))
          resolve(answer)
        })
        setDialog({ key, content })
      }),
    [],
  )
  const ask = useCallback(
    (question: Question) =>
      showDialog<Answer>((onAnswer) => <AskDialog question={question} onAnswer={onAnswer} />),
    [showDialog],
  )
  const askExcerpt = useCallback(
    (calendarName: string) =>
      showDialog<ExcerptLevel>((onAnswer) => (
        <ExcerptDialog calendarName={calendarName} onAnswer={onAnswer} />
      )),
    [showDialog],
  )

  const prepare = useCallback(
    async (item: Item, changes: ItemChanges): Promise<Prepared | null> => {
      const question = questionFor(item, store.calendar(item.calendarId), 'change', changes)
      let answer: Answer = {}
      if (question) {
        const own = { ...item, ...changes }
        setPending(own)
        const given = await ask(question)
        // Hat eine andere Rückfrage diese verdrängt, steht dort schon deren Eintrag
        setPending((shown) => (shown === own ? null : shown))
        if (!given) return null
        answer = given
      }
      const scope = impliedScope(item, changes)
      return {
        options: { ...writeOptions(question, answer), ...(scope && { scope }) },
        isNotified: wasNotified(question, answer),
      }
    },
    [store, ask],
  )

  const report = useCallback(
    (
      item: Item,
      changes: ItemChanges,
      saved: Item,
      prepared: Prepared,
      message: string,
      writes?: OwnWrites,
    ) => {
      const about = [rowKey(item), rowKey(saved)]
      if (prepared.isNotified) return toast(message + t('toastNotified'), { about, writes })
      const undo = undoChanges(item, changes, saved, prepared.options)
      return toast(message, {
        about,
        writes,
        undo: () => {
          store
            .modify(undo.item, undo.changes, undo.options)
            .catch((error: unknown) =>
              toast(t('saveFailed', item.title, errorText(error)), { about, isError: true }),
            )
        },
      })
    },
    [store, toast],
  )

  /** @returns Der gespeicherte Stand und die Meldung dazu; `null`: abgebrochen oder gescheitert */
  const changeAndReport = useCallback(
    async (
      item: Item,
      changes: ItemChanges,
      message: string,
      writes = trackWrites([item]),
    ): Promise<{ saved: Item; toastId: number } | null> => {
      const prepared = await prepare(item, changes)
      if (!prepared) return null
      try {
        const saved = await writes.run([rowKey(item)], () =>
          store.modify(item, changes, prepared.options),
        )
        writes.follow(rowKey(saved))
        const toastId = report(item, changes, saved, prepared, message, writes)
        if (changesTime(changes)) noteMoved(saved)
        return { saved, toastId }
      } catch (error) {
        const about = [rowKey(item)]
        toast(t('saveFailed', item.title, errorText(error)), { about, isError: true })
        return null
      }
    },
    [store, toast, trackWrites, prepare, report, noteMoved],
  )

  const change = useCallback(
    async (item: Item, changes: ItemChanges, message: string) =>
      (await changeAndReport(item, changes, message))?.saved ?? null,
    [changeAndReport],
  )

  const toggleDone = useCallback(
    async (task: Item, writes?: OwnWrites) => {
      const done = await changeAndReport(
        task,
        endsWaiting(task, { isCompleted: !task.isCompleted }),
        t(task.isCompleted ? 'toastReopened' : 'toastDone', task.title),
        writes,
      )
      return done?.toastId ?? null
    },
    [changeAndReport],
  )

  /**
   * Fragt, wenn nötig, schreibt und meldet. Ohne verschickte Mitteilung bietet die Meldung
   * «Rückgängig» an (V66).
   * @param known Wovon die Meldung handelt, auch wenn es scheitert
   * @returns Was `run` lieferte; `null`: abgebrochen oder gescheitert
   */
  const write = useCallback(
    async <T extends Item | undefined>(
      title: string,
      known: string[],
      question: Question | null,
      run: (options: WriteOptions) => Promise<T>,
      message: (result: T) => string,
      undo: (result: T) => Promise<unknown>,
      { more, after }: { more?: (result: T) => ToastAction; after?: (result: T) => void } = {},
    ): Promise<{ result: T } | null> => {
      let about = known
      const writes = log.track(known)
      const failed = (error: unknown) =>
        toast(t('saveFailed', title, errorText(error)), { about, isError: true })
      const answer = question ? await ask(question) : {}
      if (!answer) return null
      try {
        const result = await writes.run(known, () => run(writeOptions(question, answer)))
        // Beim Umziehen und Umwandeln bekommt der Eintrag eine neue Kennung
        if (result) {
          about = [...known, rowKey(result)]
          writes.follow(rowKey(result))
        }
        const extra = { about, writes, more: more?.(result) }
        if (wasNotified(question, answer)) toast(message(result) + t('toastNotified'), extra)
        else toast(message(result), { undo: () => void undo(result).catch(failed), ...extra })
        after?.(result)
        return { result }
      } catch (error) {
        failed(error)
        return null
      }
    },
    [toast, ask, log],
  )

  const create = useCallback(
    async (
      draft: ItemDraft,
      preview: Item,
      message: Describe,
      more?: (saved: Item) => ToastAction,
      operation?: string,
    ) => {
      const written = await write(
        draft.title,
        operation ? [operation] : [],
        questionFor(preview, store.calendar(draft.calendarId), 'create'),
        (options) => store.add(draft, options),
        message,
        (saved) => store.remove(saved),
        more && { more },
      )
      return written?.result ?? null
    },
    [store, write],
  )

  const remove = useCallback(
    async (item: Item) => {
      const written = await write(
        item.title,
        [rowKey(item)],
        questionFor(item, store.calendar(item.calendarId), 'delete'),
        async (options) => {
          await store.remove(item, options)
          return undefined
        },
        () => t('toastDeleted', item.title),
        () => store.bringBack(item),
      )
      return written !== null
    },
    [store, write],
  )

  const move = useCallback(
    async (item: Item, target: MoveTarget, changes: ItemChanges, message: Describe) => {
      // Eine Aufgabe hat keine Eingeladenen: Für sie ist der Termin abgesagt
      const isCancelled = item.type === 'event' && target.type === 'task'
      // Die Absage geht aus dem Kalender hinaus, in dem der Termin liegt (V130)
      const question = isCancelled
        ? questionFor(item, store.calendar(item.calendarId), 'delete')
        : questionFor(item, store.calendar(target.calendarId ?? item.calendarId), 'change', changes)
      // Umziehen und Umwandeln betreffen immer die ganze Serie
      const asked = question?.notify ? { ...question, askScope: false } : null
      const written = await write(
        item.title,
        [rowKey(item)],
        asked,
        (options) => store.move(item, target, changes, options),
        message,
        (saved) => store.bringBack(item, saved),
        { after: noteMoved },
      )
      return written?.result ?? null
    },
    [store, write, noteMoved],
  )

  const isToastShown = toasts.length > 0
  const actions = useMemo<Actions>(
    () => ({
      pending,
      isToastShown,
      moved,
      toast,
      trackWrites,
      dismissToast,
      extendToast,
      rewordToast,
      ask,
      askExcerpt,
      isAsking,
      prepare,
      report,
      change,
      toggleDone,
      create,
      remove,
      move,
    }),
    [
      pending,
      isToastShown,
      moved,
      toast,
      trackWrites,
      dismissToast,
      extendToast,
      rewordToast,
      ask,
      askExcerpt,
      isAsking,
      prepare,
      report,
      change,
      toggleDone,
      create,
      remove,
      move,
    ],
  )

  return (
    <ActionsContext.Provider value={actions}>
      {children}
      <ToastStack
        toasts={toasts}
        seconds={settings.toastSeconds}
        keptColor={settings.keptToastColor}
        onDismiss={dismissToast}
      />
      {dialog && <Fragment key={dialog.key}>{dialog.content}</Fragment>}
    </ActionsContext.Provider>
  )
}
