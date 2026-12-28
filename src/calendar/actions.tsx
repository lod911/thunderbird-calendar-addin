// Was der User am Kalender ändert: fragen, wenn nötig, speichern, melden, rückgängig machen.
import { type ComponentChildren, createContext } from 'preact'
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { endsWaiting } from '../core/assign/assign'
import type { Item, ItemChanges, ItemDraft, MoveTarget, WriteOptions } from '../core/calendar/types'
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
import { type ToastAction, type ToastState, ToastView } from './feedback/Toast'

export interface ToastOptions {
  undo?: () => void
  /** Ein zweiter Knopf, etwa «Im Kalender zeigen» */
  more?: ToastAction | undefined
  isError?: boolean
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
  toast(message: string, options?: ToastOptions): void
  /** Ergänzt eine Meldung, wenn sie noch zu sehen ist; ihre Zeit beginnt von vorn */
  extendToast(id: number, extra: Pick<ToastState, 'list' | 'more'>): void
  ask(question: Question): Promise<Answer | null>
  /**
   * Der erste Teil von `change`: fragt, wenn die Änderung eine Rückfrage braucht (Serie,
   * Mitteilung an Eingeladene). `null`: Der User hat abgebrochen.
   */
  prepare(item: Item, changes: ItemChanges): Promise<Prepared | null>
  /** Der letzte Teil von `change`: meldet die gespeicherte Änderung, wenn möglich mit «Rückgängig» */
  report(item: Item, changes: ItemChanges, saved: Item, prepared: Prepared, message: string): void
  /** Ändert den Eintrag. `false`: Der User hat abgebrochen oder das Speichern ist gescheitert. */
  change(item: Item, changes: ItemChanges, message: string): Promise<boolean>
  /** Hakt eine Aufgabe ab oder öffnet sie wieder */
  toggleDone(task: Item): Promise<boolean>
  /**
   * Legt einen Eintrag an.
   * @param preview Der Eintrag, wie er aussehen wird: für die Frage nach der Einladung
   * @param more Ein zweiter Knopf in der Meldung zum gespeicherten Eintrag
   */
  create(
    draft: ItemDraft,
    preview: Item,
    message: Describe,
    more?: (saved: Item) => ToastAction,
  ): Promise<boolean>
  remove(item: Item): Promise<boolean>
  /** Bringt den Eintrag in einen anderen Kalender, in die andere Art oder beides */
  move(item: Item, target: MoveTarget, changes: ItemChanges, message: Describe): Promise<boolean>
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
  const [toastState, setToast] = useState<ToastState | null>(null)
  const [pending, setPending] = useState<Item | null>(null)
  const [moved, setMoved] = useState<Moved | null>(null)
  const [asked, setAsked] = useState<{
    question: Question
    resolve(answer: Answer | null): void
  } | null>(null)
  const sequence = useRef(0)

  const toast = useCallback((message: string, options: ToastOptions = {}) => {
    sequence.current += 1
    setToast({
      id: sequence.current,
      message,
      isError: options.isError ?? false,
      undo: options.undo,
      more: options.more,
    })
  }, [])

  const extendToast = useCallback(
    (id: number, extra: Pick<ToastState, 'list' | 'more'>) =>
      setToast((current) => (current?.id === id ? { ...current, ...extra } : current)),
    [],
  )
  /** Gleich nach der Meldung zum gespeicherten Eintrag aufzurufen */
  const noteMoved = useCallback((item: Item) => setMoved({ item, toastId: sequence.current }), [])

  // Eine Meldung verschwindet nach der eingestellten Zeit; ein Fehler bleibt, bis er geschlossen wird
  const toastMs = settings.toastSeconds * 1000
  useEffect(() => {
    if (!toastState || toastState.isError) return
    const timer = setTimeout(() => setToast(null), toastMs)
    return () => clearTimeout(timer)
  }, [toastState, toastMs])

  const ask = useCallback(
    (question: Question) =>
      new Promise<Answer | null>((resolve) => {
        setAsked({ question, resolve })
      }),
    [],
  )

  const prepare = useCallback(
    async (item: Item, changes: ItemChanges): Promise<Prepared | null> => {
      const question = questionFor(item, store.calendar(item.calendarId), 'change', changes)
      let answer: Answer = {}
      if (question) {
        setPending({ ...item, ...changes })
        const given = await ask(question)
        setPending(null)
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
    (item: Item, changes: ItemChanges, saved: Item, prepared: Prepared, message: string) => {
      if (prepared.isNotified) {
        toast(message + t('toastNotified'))
        return
      }
      const undo = undoChanges(item, changes, saved, prepared.options)
      toast(message, {
        undo: () => {
          store
            .modify(undo.item, undo.changes, undo.options)
            .catch((error: unknown) =>
              toast(t('saveFailed', item.title, errorText(error)), { isError: true }),
            )
        },
      })
    },
    [store, toast],
  )

  const change = useCallback(
    async (item: Item, changes: ItemChanges, message: string): Promise<boolean> => {
      const prepared = await prepare(item, changes)
      if (!prepared) return false
      try {
        const saved = await store.modify(item, changes, prepared.options)
        report(item, changes, saved, prepared, message)
        if (changesTime(changes)) noteMoved(saved)
        return true
      } catch (error) {
        toast(t('saveFailed', item.title, errorText(error)), { isError: true })
        return false
      }
    },
    [store, toast, prepare, report, noteMoved],
  )

  const toggleDone = useCallback(
    (task: Item) =>
      change(
        task,
        endsWaiting(task, { isCompleted: !task.isCompleted }),
        t(task.isCompleted ? 'toastReopened' : 'toastDone', task.title),
      ),
    [change],
  )

  /**
   * Fragt, wenn nötig, schreibt und meldet. Ohne verschickte Mitteilung bietet die Meldung
   * «Rückgängig» an (V66).
   * @returns `false`: Der User hat abgebrochen oder das Schreiben ist gescheitert
   */
  const write = useCallback(
    async <T,>(
      title: string,
      question: Question | null,
      run: (options: WriteOptions) => Promise<T>,
      message: (result: T) => string,
      undo: (result: T) => Promise<unknown>,
      { more, after }: { more?: (result: T) => ToastAction; after?: (result: T) => void } = {},
    ): Promise<boolean> => {
      const failed = (error: unknown) =>
        toast(t('saveFailed', title, errorText(error)), { isError: true })
      const answer = question ? await ask(question) : {}
      if (!answer) return false
      try {
        const result = await run(writeOptions(question, answer))
        const extra = { more: more?.(result) }
        if (wasNotified(question, answer)) toast(message(result) + t('toastNotified'), extra)
        else toast(message(result), { undo: () => void undo(result).catch(failed), ...extra })
        after?.(result)
        return true
      } catch (error) {
        failed(error)
        return false
      }
    },
    [toast, ask],
  )

  const create = useCallback(
    (draft: ItemDraft, preview: Item, message: Describe, more?: (saved: Item) => ToastAction) =>
      write(
        draft.title,
        questionFor(preview, store.calendar(draft.calendarId), 'create'),
        (options) => store.add(draft, options),
        message,
        (saved) => store.remove(saved),
        more && { more },
      ),
    [store, write],
  )

  const remove = useCallback(
    (item: Item) =>
      write(
        item.title,
        questionFor(item, store.calendar(item.calendarId), 'delete'),
        (options) => store.remove(item, options),
        () => t('toastDeleted', item.title),
        () => store.bringBack(item),
      ),
    [store, write],
  )

  const move = useCallback(
    (item: Item, target: MoveTarget, changes: ItemChanges, message: Describe) => {
      // Eine Aufgabe hat keine Eingeladenen: Für sie ist der Termin abgesagt
      const isCancelled = item.type === 'event' && target.type === 'task'
      // Die Absage geht aus dem Kalender hinaus, in dem der Termin liegt (V130)
      const question = isCancelled
        ? questionFor(item, store.calendar(item.calendarId), 'delete')
        : questionFor(item, store.calendar(target.calendarId ?? item.calendarId), 'change', changes)
      // Umziehen und Umwandeln betreffen immer die ganze Serie
      const asked = question?.notify ? { ...question, askScope: false } : null
      return write(
        item.title,
        asked,
        (options) => store.move(item, target, changes, options),
        message,
        (saved) => store.bringBack(item, saved),
        { after: noteMoved },
      )
    },
    [store, write, noteMoved],
  )

  const actions = useMemo<Actions>(
    () => ({
      pending,
      isToastShown: toastState !== null,
      moved,
      toast,
      extendToast,
      ask,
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
      toastState,
      moved,
      toast,
      extendToast,
      ask,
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
      {toastState && (
        <ToastView
          key={toastState.id}
          toast={toastState}
          onClose={() => setToast(null)}
          onUndo={() => {
            setToast(null)
            toastState.undo?.()
          }}
          onMore={() => {
            setToast(null)
            toastState.more?.run()
          }}
        />
      )}
      {asked && (
        <AskDialog
          question={asked.question}
          onAnswer={(answer) => {
            setAsked(null)
            asked.resolve(answer)
          }}
        />
      )}
    </ActionsContext.Provider>
  )
}
