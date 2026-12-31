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
  /** `null`: Der User hat die Meldung geschlossen */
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
  const { toast, dismissToast } = useActions()
  const notices = useRef(new Map<string, ShownNotice>())

  const heard = useCallback(
    (state: TabState, isAnswer: boolean) => {
      for (const { operation, toastId } of lapsedNotices(state, [...notices.current.values()])) {
        notices.current.delete(operation)
        if (toastId !== null) dismissToast(toastId)
      }
      if (!isAnswer) return
      const { page } = state
      const place = t(state.tab === 'tasks' ? 'tasksName' : 'extensionName')
      for (const { operation, text } of dueEntries(state, [...notices.current.values()])) {
        const notice: ShownNotice = { page, operation, toastId: null }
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
        notices.current.set(operation, notice)
      }
    },
    [otherTab, toast, dismissToast],
  )

  useEffect(
    () => otherTab?.connect({ begun, show: showHere, heard }),
    [otherTab, begun, showHere, heard],
  )
  return useCallback(() => otherTab?.ask(), [otherTab])
}
