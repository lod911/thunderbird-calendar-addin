// Was der User am Kalender ändert: fragen, wenn nötig, speichern, melden, rückgängig machen.
import { type ComponentChildren, createContext } from 'preact'
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'preact/hooks'
import type { Item, ItemChanges } from '../core/calendar/types'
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
import { type ToastState, ToastView } from './feedback/Toast'

export interface ToastOptions {
  undo?: () => void
  isError?: boolean
}

export interface Actions {
  /** Ein Eintrag, der schon am neuen Ort steht, während noch gefragt wird */
  pending: Item | null
  toast(message: string, options?: ToastOptions): void
  ask(question: Question): Promise<Answer | null>
  /** Ändert den Eintrag. `false`: Der User hat abgebrochen oder das Speichern ist gescheitert. */
  change(item: Item, changes: ItemChanges, message: string): Promise<boolean>
  /** Hakt eine Aufgabe ab oder öffnet sie wieder */
  toggleDone(task: Item): Promise<boolean>
}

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

const TOAST_MS = 7000
const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

export function ActionsProvider({ children }: { children: ComponentChildren }) {
  const { store } = useApp()
  const [toastState, setToast] = useState<ToastState | null>(null)
  const [pending, setPending] = useState<Item | null>(null)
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
    })
  }, [])

  // Eine Meldung verschwindet nach sieben Sekunden; ein Fehler bleibt, bis der User ihn schliesst
  useEffect(() => {
    if (!toastState || toastState.isError) return
    const timer = setTimeout(() => setToast(null), TOAST_MS)
    return () => clearTimeout(timer)
  }, [toastState])

  const ask = useCallback(
    (question: Question) =>
      new Promise<Answer | null>((resolve) => {
        setAsked({ question, resolve })
      }),
    [],
  )

  const change = useCallback(
    async (item: Item, changes: ItemChanges, message: string): Promise<boolean> => {
      const failed = (error: unknown) =>
        toast(t('saveFailed', item.title, errorText(error)), { isError: true })
      const question = questionFor(item, store.calendar(item.calendarId), 'change', changes)
      let answer: Answer = {}
      if (question) {
        setPending({ ...item, ...changes })
        const given = await ask(question)
        setPending(null)
        if (!given) return false
        answer = given
      }
      const scope = impliedScope(item, changes)
      const options = { ...writeOptions(question, answer), ...(scope && { scope }) }
      try {
        const saved = await store.modify(item, changes, options)
        if (wasNotified(question, answer)) {
          toast(message + t('toastNotified'))
        } else {
          const undo = undoChanges(item, changes, saved, options)
          toast(message, {
            undo: () => {
              store.modify(undo.item, undo.changes, undo.options).catch(failed)
            },
          })
        }
        return true
      } catch (error) {
        failed(error)
        return false
      }
    },
    [store, toast, ask],
  )

  const toggleDone = useCallback(
    (task: Item) =>
      change(
        task,
        { isCompleted: !task.isCompleted },
        t(task.isCompleted ? 'toastReopened' : 'toastDone', task.title),
      ),
    [change],
  )

  const actions = useMemo<Actions>(
    () => ({ pending, toast, ask, change, toggleDone }),
    [pending, toast, ask, change, toggleDone],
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
