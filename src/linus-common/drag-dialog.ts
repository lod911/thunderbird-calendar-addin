// Ein Dialog des Bausteins lässt sich an seinem Titel verschieben. Die Lage gilt, bis er schliesst;
// beim nächsten Öffnen steht er wieder an seinem Platz.
import type { RefObject } from 'preact'
import { useLayoutEffect } from 'preact/hooks'

/** So viel vom Dialog bleibt mindestens im Fenster, damit man ihn wieder fassen kann */
const KEPT_X = 80
const KEPT_Y = 40

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max)

/** Ob gezogen wird: am Titel oder am Rand, nicht am Hintergrund oder an der Bildlaufleiste */
function isGrip(dialog: HTMLElement, { target, clientX, clientY }: PointerEvent): boolean {
  if (target !== dialog) return target instanceof Element && target.closest('h2') !== null
  // Auch ein Klick auf den Hintergrund eines modalen <dialog> trifft den Dialog selbst
  const box = dialog.getBoundingClientRect()
  const x = clientX - box.left - dialog.clientLeft
  const y = clientY - box.top - dialog.clientTop
  return x >= 0 && x < dialog.clientWidth && y >= 0 && y < dialog.clientHeight
}

/** Macht den Dialog verschiebbar; liefert das Aufräumen */
function makeDraggable(dialog: HTMLElement): () => void {
  let shift = { x: 0, y: 0 }
  let stop = () => {}

  const onPointerDown = (event: PointerEvent) => {
    // Der Dialog dahinter, in dessen DOM dieser liegt, bewegt sich nicht mit
    event.stopPropagation()
    if (event.button !== 0 || !isGrip(dialog, event)) return
    const start = { x: event.clientX - shift.x, y: event.clientY - shift.y }
    // Wo der Dialog ohne Verschiebung stünde
    const now = dialog.getBoundingClientRect()
    const home = { left: now.left - shift.x, right: now.right - shift.x, top: now.top - shift.y }
    const onMove = (move: PointerEvent) => {
      shift = {
        x: clamp(
          move.clientX - start.x,
          KEPT_X - home.right,
          window.innerWidth - KEPT_X - home.left,
        ),
        y: clamp(move.clientY - start.y, -home.top, window.innerHeight - KEPT_Y - home.top),
      }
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
    // Beim Ziehen wird kein Text markiert, und der Fokus bleibt, wo er ist
    event.preventDefault()
  }

  dialog.addEventListener('pointerdown', onPointerDown)
  return () => {
    dialog.removeEventListener('pointerdown', onPointerDown)
    stop()
  }
}

export function useDraggable(root: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => (root.current ? makeDraggable(root.current) : undefined), [])
}
