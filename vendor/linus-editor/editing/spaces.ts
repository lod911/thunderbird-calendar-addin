import { adjacentVisibleLeaf, type Direction, isBreak, isText, preservesSpaces } from './dom'
import { type Edit, isTextPoint } from './edit'
import type { Point } from './selection'

/*
 * HTML fasst normale Leerzeichen zusammen und blendet sie am Absatzrand aus. Damit jedes
 * getippte Leerzeichen sichtbar ist, wechseln sich geschützte und normale Leerzeichen ab.
 * Beim Bearbeiten werden die Leerzeichen neben der Stelle zuerst alle geschützt
 * (= einzeln sichtbar) und am Schluss wieder so normal wie möglich geschrieben.
 */

const NBSP = '\u00a0'
const isCollapsible = (char: string) => /[ \t\n\r\f]/.test(char)
const isSpace = (char: string | undefined) =>
  char !== undefined && (char === NBSP || isCollapsible(char))

/**
 * Verschwindet ein normales Leerzeichen am Rand des Textknotens? Ja am Zeilenrand und
 * neben einem normalen Leerzeichen im Nachbarknoten.
 */
function collapsesAt(edit: Edit, node: Text, direction: Direction): boolean {
  const leaf = adjacentVisibleLeaf({ node, offset: 0 }, edit.root, direction)
  if (!leaf || isBreak(leaf)) return true
  if (!isText(leaf)) return false
  const char = direction === 'after' ? leaf.data[0] : leaf.data.at(-1)
  return char !== undefined && isCollapsible(char)
}

function spacesAround(data: string, offset: number): { from: number; to: number } {
  let from = offset
  while (isSpace(data[from - 1])) from--
  let to = offset
  while (isSpace(data[to])) to++
  return { from, to }
}

/** Macht jedes sichtbare Leerzeichen um die Stelle geschützt und entfernt unsichtbare. */
export function makeSpacesExplicit(edit: Edit, point: Point): Point {
  if (!isTextPoint(point) || preservesSpaces(point.node)) return point
  const { node, offset } = point
  const { from, to } = spacesAround(node.data, offset)
  if (from === to) return point
  const run = [...node.data.slice(from, to)]

  let collapses = from === 0 && collapsesAt(edit, node, 'before')
  const visible = run.map((char) => {
    const shown = char === NBSP || !collapses
    collapses = char !== NBSP
    return shown
  })
  if (to === node.length && collapsesAt(edit, node, 'after')) {
    for (let i = run.length - 1; i >= 0 && run[i] !== NBSP; i--) visible[i] = false
  }

  const left = visible.slice(0, offset - from).filter(Boolean).length
  const right = visible.slice(offset - from).filter(Boolean).length
  // Rechts zuerst: die linke Ersetzung verschiebt die Stelle
  edit.replaceText(node, offset, to - offset, NBSP.repeat(right))
  edit.replaceText(node, from, offset - from, NBSP.repeat(left))
  return { node, offset: from + left }
}

/** Schreibt die Leerzeichen-Folgen im Bereich (samt direkt angrenzenden) so normal wie möglich. */
export function compactSpaces(edit: Edit, node: Text, start: number, end: number): void {
  if (preservesSpaces(node)) return
  const from = spacesAround(node.data, start).from
  const to = spacesAround(node.data, end).to
  const text = node.data.slice(from, to).replace(/[ \t\n\r\f\u00a0]+/g, (run, index: number) => {
    const runStart = from + index
    const runEnd = runStart + run.length
    const collapsesBefore = runStart === 0 && collapsesAt(edit, node, 'before')
    const collapsesAfter = runEnd === node.length && collapsesAt(edit, node, 'after')
    const lastIsNormal = !collapsesAfter && (run.length > 1 || !collapsesBefore)
    return lastIsNormal ? `${NBSP.repeat(run.length - 1)} ` : NBSP.repeat(run.length)
  })
  edit.replaceText(node, from, to - from, text)
}
