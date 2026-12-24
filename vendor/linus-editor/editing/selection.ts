/** Stelle im DOM, wie bei Range: Zeichen in einem Textknoten oder Kindindex in einem Element */
export interface Point {
  node: Node
  offset: number
}

/** Markierung mit Richtung; `anchor` gleich `focus` = Cursor */
export interface SelectionState {
  anchor: Point
  focus: Point
}

export interface PointRange {
  start: Point
  end: Point
}

export const caretAt = (point: Point): SelectionState => ({ anchor: point, focus: point })

/** Markierung innerhalb von `root`, sonst null. */
export function readSelection(root: Node): SelectionState | null {
  const selection = root.ownerDocument?.getSelection()
  const { anchorNode, focusNode } = selection ?? {}
  if (!selection || !anchorNode || !focusNode) return null
  if (!root.contains(anchorNode) || !root.contains(focusNode)) return null
  return {
    anchor: { node: anchorNode, offset: selection.anchorOffset },
    focus: { node: focusNode, offset: selection.focusOffset },
  }
}

export function writeSelection(root: Node, { anchor, focus }: SelectionState): void {
  root.ownerDocument
    ?.getSelection()
    ?.setBaseAndExtent(anchor.node, anchor.offset, focus.node, focus.offset)
}

/** Markierung in Dokumentreihenfolge. */
export function toRange({ anchor, focus }: SelectionState): PointRange {
  return isBefore(focus, anchor) ? { start: focus, end: anchor } : { start: anchor, end: focus }
}

export function isSamePoint(a: Point, b: Point): boolean {
  return a.node === b.node && a.offset === b.offset
}

function isBefore(a: Point, b: Point): boolean {
  if (a.node === b.node) return a.offset < b.offset
  const range = new Range()
  range.setStart(b.node, b.offset)
  return range.comparePoint(a.node, a.offset) < 0
}
