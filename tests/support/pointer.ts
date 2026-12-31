// Mausbewegungen für die Tests: drücken, ziehen, loslassen.
import { userEvent } from 'vitest/browser'

/**
 * Fährt mit der echten Maus über das Element, sodass `:hover` gilt. Die Bewegung wird dem Element
 * auch dann gemeldet, wenn die Maus schon dort stand.
 */
export async function hoverOver(element: Element): Promise<void> {
  await userEvent.hover(element)
  element.dispatchEvent(new PointerEvent('pointermove', { bubbles: true }))
}

/** Die echte Maus zurück in die Ecke, wo sie beim Start steht */
export async function mouseAway(): Promise<void> {
  await userEvent.hover(document.documentElement, { position: { x: 0, y: 0 } })
}

export interface Point {
  x: number
  y: number
}

function fire(type: string, { x, y }: Point, target: EventTarget, init: PointerEventInit = {}) {
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: x,
      clientY: y,
      button: 0,
      buttons: type === 'pointerup' ? 0 : 1,
      pointerId: 1,
      isPrimary: true,
      ...init,
    }),
  )
}

const under = ({ x, y }: Point): EventTarget => document.elementFromPoint(x, y) ?? document.body

export function centerOf(element: Element): Point {
  const rect = element.getBoundingClientRect()
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
}

/** Drückt die Maus auf dem Element, `offset` Pixel von seiner linken oberen Ecke */
export function press(
  element: Element,
  offset: Point = { x: 8, y: 6 },
  init: PointerEventInit = {},
): Point {
  const rect = element.getBoundingClientRect()
  const point = { x: rect.left + offset.x, y: rect.top + offset.y }
  fire('pointerdown', point, element, init)
  return point
}

export function moveTo(point: Point, init: PointerEventInit = {}): void {
  fire('pointermove', point, under(point), init)
}

export function release(point: Point): void {
  fire('pointerup', point, under(point))
}

/** Zieht das Element in zwei Schritten zum Punkt, ohne loszulassen */
export function dragTo(element: Element, to: Point, offset?: Point): Point {
  const from = press(element, offset)
  moveTo({ x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 })
  moveTo(to)
  return to
}
