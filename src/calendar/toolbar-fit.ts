// Die Kopfzeile bleibt eine Zeile (V124, V131). Statt einer festen Fensterbreite wird gemessen:
// Erst wenn es wirklich nicht mehr passt, gibt sie nach, und zwar in Stufen.
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks'

/**
 * 0: alles ausgeschrieben.
 * 1: `data-shrink="1"` zeigt nur das Symbol («Befehle»).
 * 2: auch `data-shrink="2"` (die Ansichten); die Knöpfe rücken zusammen.
 * 3: der Titel in Kurzform («21.–27.12.2026 · KW 52»).
 * 4: auch `data-shrink="4"` («Neuer Termin», «Neue Aufgabe»); die Knopfgruppen werden schmaler.
 * 5: auch `data-shrink="5"` («Heute» zum Springen). Die Bereiche bleiben immer
 *    ausgeschrieben; reicht auch das nicht, endet der Titel mit «…».
 */
const LAST_LEVEL = 5

export function fitToolbar(header: HTMLElement): void {
  // Beim Messen gibt der Titel nicht nach; sonst sähe jede Stufe passend aus
  header.dataset.measuring = ''
  const reached: number[] = []
  for (let level = 0; level <= LAST_LEVEL; level += 1) {
    if (level > 0) reached.push(level)
    // Alle erreichten Stufen, damit das CSS mit `[data-fit~="2"]` auch in Stufe 3 greift
    header.dataset.fit = reached.join(' ') || '0'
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
