import {
  adjacentLeaf,
  adjacentVisibleLeaf,
  closestBlock,
  closestCell,
  hasVisibleContent,
  indexOfNode,
  isAtomic,
  isBlock,
  isBreak,
  isCell,
  isTablePart,
  isText,
  parentOf,
  pointAfter,
} from './dom'
import { type Edit, isTextPoint } from './edit'
import { caretAt, type Point, type PointRange, toRange } from './selection'
import { compactSpaces, makeSpacesExplicit } from './spaces'

/**
 * Löscht den Bereich und setzt den Cursor an seinen Anfang. Über Absatzgrenzen hinweg
 * werden die Absätze zusammengeführt, über Zellgrenzen nie: Eine Tabelle verschwindet
 * nur ganz, sonst werden ihre Zellen geleert.
 */
export function deleteRange(edit: Edit, range: PointRange): void {
  edit.selection = { anchor: range.start, focus: range.end }
  // Der Anfang zuletzt: danach stimmen beide Stellen in edit.selection
  makeSpacesExplicit(edit, range.end)
  makeSpacesExplicit(edit, edit.selection.anchor)
  const { start, end } = toRange(edit.selection)

  const merge = planMerge(edit, start, end)
  removeContents(edit, { start, end })
  const rest = edit.selection.focus
  edit.selection = caretAt(edit.selection.anchor)
  if (merge) mergeBlocks(edit, merge, rest)
  settleCaret(edit)
  fillEmptyBlock(edit)
  const caret = edit.selection.anchor
  if (isTextPoint(caret)) compactSpaces(edit, caret.node, caret.offset, caret.offset)
}

function removeContents(edit: Edit, { start, end }: PointRange): void {
  const range = new Range()
  range.setStart(start.node, start.offset)
  range.setEnd(end.node, end.offset)
  const contains = (node: Node) => {
    const parent = parentOf(node)
    const index = indexOfNode(node)
    return range.comparePoint(parent, index) === 0 && range.comparePoint(parent, index + 1) === 0
  }

  const removals: Node[] = []
  const trims: { node: Text; from: number; to: number }[] = []
  const clearedCells: Element[] = []
  const visit = (node: Node) => {
    if (!range.intersectsNode(node)) return
    if (isText(node)) {
      const from = node === start.node ? start.offset : 0
      trims.push({ node, from, to: node === end.node ? end.offset : node.length })
    } else if (contains(node) && !isTablePart(node)) {
      removals.push(node)
    } else {
      node.childNodes.forEach(visit)
      if (isCell(node)) clearedCells.push(node)
    }
  }
  if (isText(range.commonAncestorContainer)) visit(range.commonAncestorContainer)
  else range.commonAncestorContainer.childNodes.forEach(visit)

  for (const node of removals) edit.removeNode(node)
  for (const { node, from, to } of trims) edit.replaceText(node, from, to - from, '')
  for (const cell of clearedCells) ensurePlaceholder(edit, cell)
}

interface BlockMerge {
  startBlock: Node
  endBlock: Node
  /** Der erste Absatz war schon vor dem Löschen leer */
  startWasBlank: boolean
}

function planMerge(edit: Edit, start: Point, end: Point): BlockMerge | null {
  const { root } = edit
  const startBlock = closestBlock(start.node, root)
  const endBlock = closestBlock(end.node, root)
  if (startBlock === endBlock) return null
  if (closestCell(start.node, root) !== closestCell(end.node, root)) return null
  // Zwischen zwei Blöcken (z. B. nach einer Trennlinie) gibt es keinen Absatz zum Zusammenführen
  if (isBetweenBlocks(start, root) || isBetweenBlocks(end, root)) return null
  return { startBlock, endBlock, startWasBlank: isBlank(startBlock) }
}

function isBetweenBlocks(point: Point, root: Node): boolean {
  if (isText(point.node)) return false
  const hasBlockChild = [...point.node.childNodes].some(isBlock)
  return (
    hasBlockChild && !adjacentLeaf(point, root, 'before') && !adjacentLeaf(point, root, 'after')
  )
}

/** Holt den Rest des Endabsatzes (ab `rest`) an den Cursor im Anfangsabsatz. */
function mergeBlocks(
  edit: Edit,
  { startBlock, endBlock, startWasBlank }: BlockMerge,
  rest: Point,
): void {
  const { root, selection } = edit
  if (!selection) return

  // War der erste Absatz leer, bleibt der zweite mit seinem Format bestehen
  const nested = startBlock.contains(endBlock) || endBlock.contains(startBlock)
  if (startWasBlank && !nested) {
    const first = firstCaretPoint(endBlock)
    removeWithEmptyAncestors(edit, startBlock)
    edit.setCaret(first)
    return
  }

  const anchor = selection.anchor
  let before: Node | null
  if (anchor.node === startBlock) {
    before = startBlock.childNodes[anchor.offset] ?? null
  } else {
    let child = anchor.node
    while (parentOf(child) !== startBlock) child = parentOf(child)
    before = child.nextSibling
  }
  const placeholder = adjacentLeaf(anchor, root, 'after')
  if (isPaddingBreak(edit, placeholder)) {
    if (before === placeholder) before = placeholder.nextSibling
    edit.removeNode(placeholder)
  }

  const moved = isBlank(endBlock) ? [] : inlineNodesFrom(endBlock, rest)
  for (const node of moved) edit.moveNode(node, startBlock, before)
  // Folgt im selben Container loser Text, braucht er weiterhin eine eigene Zeile
  if (startBlock.contains(endBlock) && moved.length > 0 && hasInlineAfter(endBlock, root)) {
    edit.insertNode(root.ownerDocument.createElement('br'), startBlock, before)
  }
  if (!endBlock.contains(startBlock) && isBlank(endBlock)) {
    removeWithEmptyAncestors(edit, endBlock)
  }
}

function hasInlineAfter(block: Node, root: Node): boolean {
  return block !== root && adjacentVisibleLeaf(pointAfter(block), root, 'after') !== null
}

/** Kinder von `block` ab der Stelle bis zum nächsten inneren Block. */
function inlineNodesFrom(block: Node, { node, offset }: Point): Node[] {
  const children = [...block.childNodes]
  const start = node === block ? offset : children.findIndex((child) => child.contains(node))
  const following = children.slice(start)
  const end = following.findIndex(isBlock)
  return end === -1 ? following : following.slice(0, end)
}

function removeWithEmptyAncestors(edit: Edit, block: Node): void {
  let node = block
  let parent = parentOf(node)
  edit.removeNode(node)
  while (parent !== edit.root && !isCell(parent) && !hasVisibleContent(parent)) {
    node = parent
    parent = parentOf(node)
    edit.removeNode(node)
  }
}

/** Absatz ohne Inhalt; ein einzelnes `<br>` hält ihn nur offen. */
export function isBlank(block: Node): boolean {
  if (!(block instanceof Element)) return !hasVisibleContent(block)
  if (/[^ \t\n\r\f]/.test(block.textContent ?? '')) return false
  const atoms = [...block.querySelectorAll('*')].filter(isAtomic)
  return atoms.length === 0 || (atoms.length === 1 && isBreak(atoms[0] ?? null))
}

/** Ein `<br>` am Absatzende ist unsichtbar; es hält höchstens eine leere Zeile offen. */
export function isPaddingBreak(edit: Edit, node: Node | null): node is HTMLBRElement {
  return isBreak(node) && !adjacentVisibleLeaf(pointAfter(node), edit.root, 'after')
}

/** Erste Cursorstelle in einem Block. */
export function firstCaretPoint(block: Node): Point {
  let node = block
  while (node.firstChild && !isAtomic(node.firstChild)) node = node.firstChild
  return { node, offset: 0 }
}

function lastCaretPoint(block: Node): Point {
  let node = block
  while (node.lastChild && !isAtomic(node.lastChild)) node = node.lastChild
  return { node, offset: isText(node) ? node.length : node.childNodes.length }
}

/** Steht der Cursor zwischen Blöcken, in den nächsten (sonst vorherigen) Absatz setzen. */
function settleCaret(edit: Edit): void {
  const caret = edit.selection?.anchor
  if (!caret || !isBetweenBlocks(caret, edit.root)) return
  const next = caret.node.childNodes[caret.offset] ?? null
  const previous = caret.node.childNodes[caret.offset - 1] ?? null
  if (isBlock(next) && !isAtomic(next)) edit.setCaret(firstCaretPoint(next))
  else if (isBlock(previous) && !isAtomic(previous)) edit.setCaret(lastCaretPoint(previous))
}

/** Sorgt dafür, dass im Absatz des Cursors geschrieben werden kann. */
function fillEmptyBlock(edit: Edit): void {
  const caret = edit.selection?.anchor
  if (!caret) return
  const { root } = edit
  if (!hasVisibleContent(root) && ![...root.childNodes].some(isBlock)) {
    for (const child of [...root.childNodes]) edit.removeNode(child)
    const paragraph = root.ownerDocument.createElement('p')
    edit.insertNode(paragraph, root, null)
    ensurePlaceholder(edit, paragraph)
    edit.setCaret({ node: paragraph, offset: 0 })
    return
  }
  const block = closestBlock(caret.node, root)
  if (block !== root) ensurePlaceholder(edit, block, caret)
}

/**
 * Setzt in einen leeren Block ein `<br>`, damit er eine Zeile hoch bleibt. Mit `caret`
 * kommt es an die Cursorstelle, damit das Zeichenformat dort erhalten bleibt.
 */
export function ensurePlaceholder(edit: Edit, block: Node, caret?: Point): void {
  if (hasVisibleContent(block)) return
  const inside = caret && block.contains(caret.node)
  const { node, offset } = inside ? caret : firstCaretPoint(block)
  const br = edit.root.ownerDocument.createElement('br')
  if (isText(node)) edit.insertNode(br, parentOf(node), node.nextSibling)
  else edit.insertNode(br, node, node.childNodes[offset] ?? null)
}
