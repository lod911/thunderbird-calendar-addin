// Die Breite des seitlichen Felds: Der Mensch zieht sie am Griff an der linken Kante.

/** Die Vorgabe, in Pixeln */
export const PANEL_WIDTH = 372
export const MIN_PANEL_WIDTH = 300
export const MAX_PANEL_WIDTH = 760
/** So viel bleibt der Ansicht neben dem Feld, solange es nicht über ihr liegt */
export const PANEL_REST = 480
/** Ein Schritt mit Pfeil links oder Pfeil rechts auf dem Griff */
const STEP = 16

/**
 * Die Breite innerhalb der Grenzen, auf ganze Pixel.
 *
 * @param room so viel Platz steht dem Feld höchstens zu; schmaler als das schmalste Feld wird es nie
 */
export function fitPanelWidth(width: number, room = MAX_PANEL_WIDTH): number {
  const max = Math.max(MIN_PANEL_WIDTH, Math.min(MAX_PANEL_WIDTH, Math.floor(room)))
  return Math.min(max, Math.max(MIN_PANEL_WIDTH, Math.round(width)))
}

/** @param direction `1`: breiter, `-1`: schmaler */
export const steppedPanelWidth = (width: number, direction: 1 | -1, room?: number): number =>
  fitPanelWidth(width + direction * STEP, room)
