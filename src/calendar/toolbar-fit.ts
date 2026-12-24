// Die Kopfzeile bleibt eine Zeile (V124). Statt einer festen Fensterbreite wird gemessen: Erst
// wenn es wirklich nicht mehr passt, schrumpfen Knöpfe auf ihr Symbol, und zwar in Stufen.
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks'

/**
 * 0: alles ausgeschrieben. 1: `data-shrink="1"` zeigt nur das Symbol («Befehle»).
 * 2: auch `data-shrink="2"` (die Ansichten). Was kein `data-shrink` trägt, bleibt ausgeschrieben.
 */
const LEVELS = [0, 1, 2]

export function fitToolbar(header: HTMLElement): void {
  // Beim Messen gibt der Titel nicht nach; sonst sähe jede Stufe passend aus
  header.dataset.measuring = ''
  for (const level of LEVELS) {
    header.dataset.fit = String(level)
    if (header.scrollWidth <= header.clientWidth) break
  }
  delete header.dataset.measuring
}

/** Misst nach jedem Zeichnen und wenn sich die Breite des Fensters ändert */
export function useToolbarFit() {
  const header = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    if (header.current) fitToolbar(header.current)
  })
  useEffect(() => {
    const element = header.current
    if (!element) return
    const observer = new ResizeObserver(() => fitToolbar(element))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  return header
}
