import { ensurePlaceholder, firstCaretPoint, isPaddingBreak } from './delete-range'
import {
  adjacentLeaf,
  adjacentVisibleLeaf,
  closestBlock,
  hasVisibleContent,
  isBlock,
  isText,
  parentOf,
  pointAfter,
} from './dom'
import { type Edit, isTextPoint } from './edit'
import type { Point } from './selection'
import { compactSpaces, makeSpacesExplicit } from './spaces'

export interface InsertedText {
  node: Text
  from: number
  to: number
}

/** Fügt Text am Cursor ein; er übernimmt das Zeichenformat der Stelle. */
export function insertText(edit: Edit, text: string): InsertedText | null {
  if (!edit.selection || !text) return null
  const { node, offset } = makeSpacesExplicit(edit, textPointAt(edit, edit.selection.anchor))
  if (!isText(node)) return null
  edit.replaceText(node, offset, 0, text)
  const end = offset + text.length
  edit.setCaret({ node, offset: end })
  if (end === node.length) {
    const next = adjacentLeaf({ node, offset: end }, edit.root, 'after')
    if (isPaddingBreak(edit, next)) edit.removeNode(next)
  }
  compactSpaces(edit, node, offset, end)
  return { node, from: offset, to: end }
}

/** Mehrzeiliger reiner Text: jede Zeile wird ein eigener Absatz. */
export function insertPlainText(edit: Edit, text: string): void {
  text.split(/\r\n|\r|\n/).forEach((line, index) => {
    if (index > 0) insertParagraph(edit)
    insertText(edit, line)
  })
}

/** Shift+Enter: neue Zeile im selben Absatz. */
export function insertLineBreak(edit: Edit): void {
  prepareCaret(edit)
  if (!edit.selection) return
  const { parent, before } = splitTextAt(edit, makeSpacesExplicit(edit, edit.selection.anchor))
  const doc = edit.root.ownerDocument
  const br = doc.createElement('br')
  edit.insertNode(br, parent, before)
  // Ein <br> am Absatzende ist unsichtbar: Die neue Zeile braucht ein zweites
  if (!adjacentVisibleLeaf(pointAfter(br), edit.root, 'after')) {
    edit.insertNode(doc.createElement('br'), parent, br.nextSibling)
  }
  edit.setCaret(pointAfter(br))
  compactBeside(edit, br.previousSibling, br.nextSibling)
}

/** Enter: teilt den Absatz. Wo es keinen teilbaren gibt (Zelle, loser Text), neue Zeile. */
export function insertParagraph(edit: Edit): void {
  prepareCaret(edit)
  if (!edit.selection) return
  const block = closestBlock(edit.selection.anchor.node, edit.root)
  if (block === edit.root || !isSplittable(block)) {
    insertLineBreak(edit)
    return
  }

  const caret = makeSpacesExplicit(edit, edit.selection.anchor)
  const atEnd = !adjacentVisibleLeaf(caret, edit.root, 'after') && !hasTextAfter(caret)
  let { parent, before } = splitTextAt(edit, caret)
  while (parent !== block) {
    const element = parent as Element
    const hasContentAfter = before !== null
    const outer = parentOf(element)
    // Am Ende eines Links beginnt der neue Absatz ohne Link
    if (hasContentAfter || element.tagName !== 'A') {
      const clone = cloneShell(element)
      edit.insertNode(clone, outer, element.nextSibling)
      moveFrom(edit, before, clone)
      before = clone
    } else {
      before = element.nextSibling
    }
    parent = outer
  }

  // Nach einer Überschrift geht es mit normalem Text weiter
  const next =
    atEnd && /^H[1-6]$/.test(block.tagName)
      ? edit.root.ownerDocument.createElement('p')
      : cloneShell(block)
  edit.insertNode(next, parentOf(block), block.nextSibling)
  moveFrom(edit, before, next)
  ensurePlaceholder(edit, block)
  ensurePlaceholder(edit, next)
  const start = firstCaretPoint(next)
  edit.setCaret(start)
  compactBeside(edit, block.lastChild, start.node)
}

/** Nur eigentliche Absätze teilen; z. B. die Signatur (`div` mit Klasse) bleibt ein Stück. */
function isSplittable(block: Node): block is Element {
  if (!(block instanceof Element)) return false
  if (/^(P|H[1-6]|LI|DD|DT)$/.test(block.tagName)) return true
  const { tagName, classList, id, children } = block
  return tagName === 'DIV' && classList.length === 0 && !id && ![...children].some(isBlock)
}

/** Kopie ohne Inhalt und ohne Kennung. */
export function cloneShell(element: Element): Element {
  const clone = element.cloneNode(false) as Element
  // Kennungen müssen eindeutig bleiben
  clone.removeAttribute('id')
  clone.removeAttribute('name')
  return clone
}

/** Verschiebt `first` und alle folgenden Geschwister ans Ende von `target`. */
export function moveFrom(edit: Edit, first: Node | null, target: Node): void {
  for (let node = first; node; ) {
    const next: Node | null = node.nextSibling
    edit.moveNode(node, target, null)
    node = next
  }
}

const hasTextAfter = (point: Point) => isTextPoint(point) && point.offset < point.node.length

/** Trennt den Textknoten an der Stelle und liefert sie als Elternelement + Folgeknoten. */
function splitTextAt(edit: Edit, { node, offset }: Point): { parent: Node; before: Node | null } {
  if (!isText(node)) return { parent: node, before: node.childNodes[offset] ?? null }
  const parent = parentOf(node)
  if (offset === 0) return { parent, before: node }
  return { parent, before: edit.splitText(node, offset) ?? node.nextSibling }
}

/** Leerzeichen am neuen Zeilenende und Zeilenanfang sichtbar halten. */
function compactBeside(edit: Edit, left: Node | null, right: Node | null): void {
  let last = left
  while (last?.lastChild) last = last.lastChild
  if (isText(last)) compactSpaces(edit, last, last.length, last.length)
  let first = right
  while (first?.firstChild) first = first.firstChild
  if (isText(first)) compactSpaces(edit, first, 0, 0)
}

/** Textstelle zum Schreiben: im Textknoten daneben, sonst in einem neuen. */
function textPointAt(edit: Edit, point: Point): Point {
  if (isText(point.node)) return point
  prepareCaret(edit)
  const { node, offset } = edit.selection?.anchor ?? point
  if (isText(node)) return { node, offset }
  const previous = node.childNodes[offset - 1] ?? null
  if (isText(previous)) return { node: previous, offset: previous.length }
  const next = node.childNodes[offset] ?? null
  if (isText(next)) return { node: next, offset: 0 }
  const text = edit.root.ownerDocument.createTextNode('')
  edit.insertNode(text, node, next)
  return { node: text, offset: 0 }
}

/**
 * Bringt den Cursor an eine Stelle, an der geschrieben werden kann: vor das unsichtbare
 * `<br>` einer leeren Zeile und, im leeren Bereich oder zwischen Blöcken, in einen neuen Absatz.
 */
export function prepareCaret(edit: Edit): void {
  const caret = edit.selection?.anchor
  if (!caret) return
  const { root } = edit
  const previous = caret.node.childNodes[caret.offset - 1] ?? null
  if (isPaddingBreak(edit, previous)) {
    edit.setCaret({ node: caret.node, offset: caret.offset - 1 })
    return
  }
  if (caret.node !== root) return
  const isEmpty = !hasVisibleContent(root) && ![...root.childNodes].some(isBlock)
  const betweenBlocks =
    [...root.childNodes].some(isBlock) &&
    !adjacentLeaf(caret, root, 'before') &&
    !adjacentLeaf(caret, root, 'after')
  if (!isEmpty && !betweenBlocks) return
  const paragraph = root.ownerDocument.createElement('p')
  edit.insertNode(paragraph, root, root.childNodes[caret.offset] ?? null)
  ensurePlaceholder(edit, paragraph)
  edit.setCaret({ node: paragraph, offset: 0 })
}
