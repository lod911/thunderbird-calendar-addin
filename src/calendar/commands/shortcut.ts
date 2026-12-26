// Das Kürzel für das Befehlsmenü, in der Seite gedrückt: im Kalender-Tab und im Tab der Aufgaben.
import { useEffect, useRef } from 'preact/hooks'

/** Ctrl+Shift+P, auf dem Mac mit der Befehlstaste (V166) */
const isCommandsKey = (event: KeyboardEvent) =>
  (event.ctrlKey || event.metaKey) && event.shiftKey && !event.altKey && /^p$/i.test(event.key)

/** Über einer Frage oder einem anderen Dialog öffnet sich nichts Zweites */
export const isDialogOpen = (): boolean => document.querySelector('[aria-modal="true"]') !== null

/** @param open öffnet das Befehlsmenü; gerufen wird nur, wenn kein anderer Dialog offen ist */
export function useCommandsShortcut(open: () => void): void {
  const current = useRef(open)
  current.current = open
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!isCommandsKey(event)) return
      event.preventDefault()
      if (!isDialogOpen()) current.current()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])
}
