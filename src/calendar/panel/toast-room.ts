// Die Meldungen unten im Fenster weichen dem offenen Feld aus: Eine bleibende Meldung verdeckte
// sonst «Speichern» und «Abbrechen», bis der User sie wegklickt (E40).
import type { RefObject } from 'preact'
import { useEffect, useLayoutEffect } from 'preact/hooks'

/** So viel Platz links vom Feld genügt den Meldungen; sonst stehen sie über seiner Fusszeile */
const MIN_ROOM = 320

const place = (side: 'right' | 'bottom', pixels: number) =>
  document.documentElement.style.setProperty(`--toasts-${side}`, `${pixels}px`)

/** `offsetWidth` und `offsetHeight` übergehen, dass sich das Feld beim Öffnen noch hereinschiebt */
function makeRoom(panel: HTMLElement) {
  const feet = [...panel.querySelectorAll<HTMLElement>('.pf')].map((foot) => foot.offsetHeight)
  const isBeside = window.innerWidth - panel.offsetWidth >= MIN_ROOM
  place('right', isBeside ? panel.offsetWidth : 0)
  place('bottom', isBeside ? 0 : Math.max(0, ...feet))
}

/** Misst nach jedem Zeichnen und wenn sich Feld oder Fenster in der Grösse ändern */
export function useToastRoom(root: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    if (root.current) makeRoom(root.current)
  })
  useEffect(() => {
    const panel = root.current
    if (!panel) return
    const measure = () => makeRoom(panel)
    const observer = new ResizeObserver(measure)
    observer.observe(panel)
    window.addEventListener('resize', measure)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', measure)
      place('right', 0)
      place('bottom', 0)
    }
  }, [root])
}
