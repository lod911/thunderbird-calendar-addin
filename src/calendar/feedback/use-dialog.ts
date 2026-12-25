// Was jeder Dialog braucht: Fokus hinein, Tab bleibt drin, Escape schliesst, Fokus danach zurück;
// dazu lässt er sich am Kopf verschieben (K9.7).
import type { RefObject } from 'preact'
import { useEffect } from 'preact/hooks'
import { useDraggable } from './drag-dialog'

const FOCUSABLE = 'button:not([disabled]), input, select, textarea, [tabindex="0"]'

/**
 * @param root Der Dialog
 * @param first Was beim Öffnen den Fokus bekommt; ohne Angabe der Dialog selbst
 * @returns Der Tastatur-Handler für den Dialog
 */
export function useDialog(
  root: RefObject<HTMLElement | null>,
  onClose: () => void,
  first?: RefObject<HTMLElement | null>,
): (event: KeyboardEvent) => void {
  useDraggable(root)
  useEffect(() => {
    const before = document.activeElement
    ;(first?.current ?? root.current)?.focus()
    return () => {
      if (before instanceof HTMLElement && before.isConnected) before.focus()
    }
  }, [])

  return (event) => {
    if (event.key === 'Escape') {
      event.stopPropagation()
      onClose()
      return
    }
    if (event.key !== 'Tab') return
    const items = [...(root.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])]
    const [start, end] = [items[0], items.at(-1)]
    if (
      event.shiftKey &&
      (document.activeElement === start || document.activeElement === root.current)
    ) {
      event.preventDefault()
      end?.focus()
    } else if (!event.shiftKey && document.activeElement === end) {
      event.preventDefault()
      start?.focus()
    }
  }
}
