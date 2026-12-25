// Mausrad als Schritte: zum Blättern in den Ansichten und im Overlay «Wann?».

/** So viel Weg des Rads ergibt einen Schritt; ein Touchpad meldet viele kleine Bewegungen */
const WHEEL_STEP_PX = 50

/**
 * Die Richtung des nächsten Schritts (-1 oder 1), sobald genug Weg beisammen ist; sonst 0.
 * @param rest Sammelt den Weg zwischen den Aufrufen
 */
export function wheelStep(event: WheelEvent, rest: { current: number }): number {
  // Firefox meldet das Rad mit Shift als seitliche Bewegung
  const delta = event.deltaY || event.deltaX
  rest.current += event.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? delta : delta * 100
  const steps = Math.trunc(rest.current / WHEEL_STEP_PX)
  if (steps === 0) return 0
  rest.current = 0
  return Math.sign(steps)
}
