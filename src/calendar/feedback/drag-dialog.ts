// Dialoge und Overlays lassen sich an ihrem Kopf verschieben (K9.7). Die Lage gilt, bis der Dialog
// schliesst; beim nächsten Öffnen steht er wieder an seinem Platz.
import type { RefObject } from 'preact'
import { useEffect } from 'preact/hooks'

/** Woran gezogen wird: Titel und Kopfzeilen, dazu der Rand des Dialogs selbst */
const GRIP = 'h2, .shead, .pkh, .cx, [data-grip]'
/** Das Befehlsmenü im eigenen Fenster füllt dieses: Dort bewegt man das Fenster */
const FIXED = '.mailwin > .scrim .pal'
/** Was seine eigene Arbeit behält */
const BUSY = 'button, input, select, textarea, a, label, [role="option"], [role="tab"]'
/** So viel vom Dialog bleibt mindestens im Fenster, damit man ihn wieder fassen kann */
const KEPT_X = 80
const KEPT_Y = 40

/** Die Verschiebung, mit der der Dialog (an `box`) noch fassbar im Fenster bleibt */
export function clampShift(
  shift: { x: number; y: number },
  box: { left: number; right: number; top: number },
  view: { width: number; height: number },
): { x: number; y: number } {
  const x = Math.min(Math.max(shift.x, KEPT_X - box.right), view.width - KEPT_X - box.left)
  const y = Math.min(Math.max(shift.y, -box.top), view.height - KEPT_Y - box.top)
  return { x, y }
}

/** Macht den Dialog verschiebbar; liefert das Aufräumen */
export function makeDraggable(dialog: HTMLElement): () => void {
  let shift = { x: 0, y: 0 }
  let stop = () => {}

  const onPointerDown = (event: PointerEvent) => {
    const target = event.target instanceof Element ? event.target : null
    if (event.button !== 0 || !target || target.closest(BUSY) || dialog.matches(FIXED)) return
    if (target !== dialog && !target.closest(GRIP)) return
    const start = { x: event.clientX - shift.x, y: event.clientY - shift.y }
    // Wo der Dialog ohne Verschiebung stünde
    const now = dialog.getBoundingClientRect()
    const home = { left: now.left - shift.x, right: now.right - shift.x, top: now.top - shift.y }
    const onMove = (move: PointerEvent) => {
      shift = clampShift({ x: move.clientX - start.x, y: move.clientY - start.y }, home, {
        width: window.innerWidth,
        height: window.innerHeight,
      })
      dialog.style.translate = `${shift.x}px ${shift.y}px`
    }
    stop()
    stop = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
      stop = () => {}
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
    // Beim Ziehen wird kein Text markiert
    event.preventDefault()
  }

  dialog.addEventListener('pointerdown', onPointerDown)
  return () => {
    dialog.removeEventListener('pointerdown', onPointerDown)
    stop()
  }
}

export function useDraggable(root: RefObject<HTMLElement | null>): void {
  useEffect(() => (root.current ? makeDraggable(root.current) : undefined), [])
}
