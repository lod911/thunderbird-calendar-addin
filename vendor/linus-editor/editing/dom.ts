import type { Point } from './selection'

const BLOCK_TAGS = new Set(
  (
    'ADDRESS ARTICLE ASIDE BLOCKQUOTE BODY CAPTION CENTER COL COLGROUP DD DETAILS DIV DL DT ' +
    'FIELDSET FIGCAPTION FIGURE FOOTER FORM H1 H2 H3 H4 H5 H6 HEADER HR LI MAIN NAV OL P PRE ' +
    'SECTION TABLE TBODY TD TFOOT TH THEAD TR UL'
  ).split(' '),
)

/** Inline-Elemente, die nur Format tragen: leer sind sie überflüssig, gleiche Nachbarn verschmelzen */
const FORMAT_TAGS = new Set(
  'A ABBR B BIG CITE CODE DEL EM FONT I INS KBD MARK S SMALL SPAN STRIKE STRONG SUB SUP TT U VAR'.split(
    ' ',
  ),
)

/** Elemente mit eigenem Inhalt, in denen kein Cursor steht */
const ATOMIC_TAGS = new Set(
  'AUDIO BR BUTTON CANVAS EMBED HR IFRAME IMG INPUT MATH OBJECT SELECT SVG TEXTAREA VIDEO WBR'.split(
    ' ',
  ),
)

const TABLE_PART_TAGS = new Set('CAPTION COL COLGROUP TBODY TD TFOOT TH THEAD TR'.split(' '))

const hasTag = (node: Node | null, tags: Set<string>): node is Element =>
  node instanceof Element && tags.has(node.tagName.toUpperCase())

export const isText = (node: Node | null): node is Text => node instanceof Text
export const isBlock = (node: Node | null): node is Element => hasTag(node, BLOCK_TAGS)
export const isFormatElement = (node: Node | null): node is Element => hasTag(node, FORMAT_TAGS)
export const isAtomic = (node: Node | null): node is Element => hasTag(node, ATOMIC_TAGS)
export const isTablePart = (node: Node | null): node is Element => hasTag(node, TABLE_PART_TAGS)
export const isCell = (node: Node | null): node is Element =>
  node instanceof HTMLTableCellElement || node instanceof HTMLTableCaptionElement
export const isBreak = (node: Node | null): node is HTMLBRElement => node instanceof HTMLBRElement

export function indexOfNode(node: Node): number {
  let index = 0
  for (let prev = node.previousSibling; prev; prev = prev.previousSibling) index++
  return index
}

export function parentOf(node: Node): Node {
  if (!node.parentNode) throw new Error('Knoten ist nicht eingehängt')
  return node.parentNode
}

export const pointBefore = (node: Node): Point => ({
  node: parentOf(node),
  offset: indexOfNode(node),
})
export const pointAfter = (node: Node): Point => ({
  node: parentOf(node),
  offset: indexOfNode(node) + 1,
})

/** Nächstes umgebendes Block-Element (auch der Knoten selbst), höchstens `root`. */
export function closestBlock(node: Node, root: Node): Node {
  let current = node
  while (current !== root && !isBlock(current)) current = parentOf(current)
  return current
}

/** Tabellenzelle, in der `node` liegt, oder `root`: Grenze, über die nie zusammengeführt wird. */
export function closestCell(node: Node, root: Node): Node {
  let current = node
  while (current !== root && !isCell(current)) current = parentOf(current)
  return current
}

export type Direction = 'before' | 'after'

/**
 * Nächster Inhalt (Text, Bild, Zeilenumbruch …) neben der Stelle, ohne den Absatz zu
 * verlassen. Null am Rand des Absatzes. Steht die Stelle in einem Textknoten, beginnt
 * die Suche ausserhalb davon.
 */
export function adjacentLeaf(point: Point, root: Node, direction: Direction): Node | null {
  const step = (node: Node) => (direction === 'after' ? node.nextSibling : node.previousSibling)
  const inText = isText(point.node)
  let up = inText ? parentOf(point.node) : point.node
  let next: Node | null = inText
    ? step(point.node)
    : (point.node.childNodes[direction === 'after' ? point.offset : point.offset - 1] ?? null)

  for (;;) {
    while (!next) {
      if (up === root || isBlock(up)) return null
      next = step(up)
      up = parentOf(up)
    }
    if (isBlock(next)) return null
    if (isAtomic(next) || (isText(next) && next.length > 0)) return next
    const child: Node | null = direction === 'after' ? next.firstChild : next.lastChild
    if (child) up = next
    next = child ?? step(next)
  }
}

const BLANK = /^[ \t\n\r\f]*$/

/** Nur Zeichen, die HTML zusammenfasst (geschützte Leerzeichen zählen als Text). */
export const isWhitespace = (text: string): boolean => BLANK.test(text)

/** Wie `adjacentLeaf`, übergeht aber Leerraum am Absatzrand, den der Browser nicht darstellt. */
export function adjacentVisibleLeaf(point: Point, root: Node, direction: Direction): Node | null {
  const leaf = adjacentLeaf(point, root, direction)
  if (!isText(leaf) || !BLANK.test(leaf.data) || preservesSpaces(leaf)) return leaf
  return adjacentVisibleLeaf({ node: leaf, offset: 0 }, root, direction) ? leaf : null
}

export function hasVisibleContent(node: Node): boolean {
  if (isText(node)) return !BLANK.test(node.data)
  // Auch eine Tabelle mit leeren Zellen ist sichtbar
  if (isAtomic(node) || node instanceof HTMLTableElement) return true
  return [...node.childNodes].some(hasVisibleContent)
}

/** Text in `<pre>` & Co.: Leerzeichen bleiben dort, wie sie sind. */
export function preservesSpaces(text: Text): boolean {
  const parent = text.parentElement
  return parent !== null && /^(pre|break-spaces)/.test(getComputedStyle(parent).whiteSpace)
}
