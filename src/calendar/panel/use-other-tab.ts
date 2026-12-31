// Meldet, was in der anderen Lasche angefangen ist, wenn hier ein neuer Eintrag aufgeht, und sagt
// ihr, was hier angefangen ist.
import { useCallback, useEffect, useRef } from 'preact/hooks'
import {
  type BegunEntry,
  dueEntries,
  lapsedNotices,
  type Notice,
  type TabState,
} from '../../core/panel/other-tab'
import { useActions } from '../actions'
import { t, useApp } from '../app-context'

interface ShownNotice extends Notice {
  /** Der Eintrag wird gerade gespeichert: Die Meldung kommt erst, wenn das scheitert */
  isWaiting: boolean
  text: string
  /** `null`: Es steht keine Meldung, oder der User hat sie geschlossen */
  toastId: number | null
}

/**
 * @param begun Was hier angefangen ist
 * @param showHere Zeigt einen davon im Feld
 * @returns fragt die andere Lasche, was dort angefangen ist
 */
export function useOtherTab(
  begun: () => BegunEntry[],
  showHere: (operation: string) => void,
): () => void {
  const { otherTab } = useApp()
  const { toast, dismissToast, rewordToast } = useActions()
  const notices = useRef(new Map<string, ShownNotice>())

  const heard = useCallback(
    (state: TabState, isAnswer: boolean) => {
      for (const { operation, toastId } of lapsedNotices(state, [...notices.current.values()])) {
        notices.current.delete(operation)
        if (toastId !== null) dismissToast(toastId)
      }
      for (const { operation, text } of state.begun) {
        const notice = notices.current.get(operation)
        if (!notice || notice.toastId === null || notice.text === text) continue
        notice.text = text
        rewordToast(notice.toastId, text)
      }
      const { page } = state
      const place = t(state.tab === 'tasks' ? 'tasksName' : 'extensionName')
      const due = dueEntries(state, [...notices.current.values()], isAnswer)
      for (const { operation, text, isSaving } of due) {
        const notice: ShownNotice = { page, operation, text, isWaiting: isSaving, toastId: null }
        notices.current.set(operation, notice)
        if (isSaving) continue
        notice.toastId = toast(text, {
          keep: {
            closeLabel: t('panelKeptElsewhereClose', place),
            onDiscard: () => {
              notice.toastId = null
            },
          },
          more: {
            label: t('panelBringBack'),
            run: () => {
              // Gilt nur einmal, auch bei einem Doppelklick
              if (notices.current.delete(operation)) otherTab?.bringBack({ page, operation })
            },
          },
        })
      }
    },
    [otherTab, toast, dismissToast, rewordToast],
  )
  const unanswered = useCallback(() => void toast(t('panelBringBackFailed')), [toast])

  useEffect(
    () => otherTab?.connect({ begun, show: showHere, heard, unanswered }),
    [otherTab, begun, showHere, heard, unanswered],
  )
  return useCallback(() => otherTab?.ask(), [otherTab])
}
