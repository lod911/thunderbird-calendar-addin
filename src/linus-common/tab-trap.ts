const FOCUSABLE = ':is(button, input, select, textarea, [tabindex="0"]):not(:disabled)'

/** Tab und Umschalt+Tab gehen in `root` im Kreis und verlassen den Dialog nicht */
export function keepTabInside(event: KeyboardEvent, root: HTMLElement | null): void {
  if (event.key !== 'Tab' || !root) return
  const items = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)]
  const [start, end] = [items[0], items.at(-1)]
  const active = document.activeElement
  if (event.shiftKey && (active === start || active === root)) {
    event.preventDefault()
    end?.focus()
  } else if (!event.shiftKey && active === end) {
    event.preventDefault()
    start?.focus()
  }
}
