import {
  adjacentVisibleLeaf,
  isBlock,
  isCell,
  isFormatElement,
  isText,
  isWhitespace,
  parentOf,
} from '../editing/dom'
import type { Edit } from '../editing/edit'
import type { PointRange } from '../editing/selection'
import {
  createFormatElements,
  type InlineFormat,
  isSameFormat,
  readInlineFormat,
} from './inline-format'

/** Textknoten, die im Bereich liegen; an den Rändern werden sie dafür geteilt. */
export function isolateTextNodes(edit: Edit, { start, end }: PointRange): Text[] {
  // Das Ende zuerst: Der vordere Teil behält seinen Knoten, der Anfang bleibt gültig
  if (isText(end.node)) edit.splitText(end.node, end.offset)
  let first = start
  if (isText(start.node) && start.offset > 0) {
    const tail = edit.splitText(start.node, start.offset)
    const same = end.node === start.node
    first = tail ? { node: tail, offset: 0 } : start
    if (same && tail) return collect(edit, tail)
    if (same) return []
  }
  const range = new Range()
  range.setStart(first.node, first.offset)
  range.setEnd(end.node, end.offset)
  const walker = edit.root.ownerDocument.createTreeWalker(
    range.commonAncestorContainer,
    NodeFilter.SHOW_TEXT,
  )
  const nodes: Text[] = []
  let node: Node | null = isText(walker.currentNode) ? walker.currentNode : walker.nextNode()
  for (; node; node = walker.nextNode()) {
    if (!isText(node) || !range.intersectsNode(node)) continue
    // Nur berührt, nicht enthalten: Bereich beginnt am Ende bzw. endet am Anfang des Knotens
    if (node === first.node && first.offset === node.length && node.length > 0) continue
    if (node === end.node && end.offset === 0) continue
    nodes.push(...collect(edit, node))
  }
  return nodes
}

function collect(edit: Edit, node: Text): Text[] {
  if (node.length === 0) return []
  if (!isWhitespace(node.data)) return [node]
  // Einrückungen zwischen Blöcken sind kein Text
  const point = { node, offset: 0 }
  const besideText =
    adjacentVisibleLeaf(point, edit.root, 'before') ||
    adjacentVisibleLeaf({ node, offset: node.length }, edit.root, 'after')
  return besideText ? [node] : []
}

/** Ändert das Zeichenformat der Textknoten und schreibt es in einheitlicher Form. */
export function changeInlineFormat(
  edit: Edit,
  nodes: readonly Text[],
  change: (format: InlineFormat) => InlineFormat,
): void {
  for (const node of nodes) {
    const before = readInlineFormat(node)
    const after = change(before)
    const canonical = createFormatElements(after, edit.root.ownerDocument)
    if (isSameFormat(before, after) && isWrittenAs(node, canonical)) continue
    writeInlineFormat(edit, node, after)
  }
}

/** Steht das Format schon in der einheitlichen Schreibweise da? */
function isWrittenAs(node: Text, elements: readonly Element[]): boolean {
  const actual: string[] = []
  for (let parent = node.parentNode; isFormatElement(parent); parent = parent.parentNode) {
    actual.unshift((parent.cloneNode(false) as Element).outerHTML)
  }
  return (
    actual.length === elements.length &&
    elements.every((element, i) => element.outerHTML === actual[i])
  )
}

/** Löst den Textknoten aus allen Format-Elementen und hüllt ihn in die passenden neuen. */
export function writeInlineFormat(edit: Edit, node: Text, format: InlineFormat): void {
  for (let parent = parentOf(node); isFormatElement(parent); parent = parentOf(node)) {
    isolateInParent(edit, node, parent)
    edit.unwrapElement(parent)
  }
  let inner: Node = node
  for (const element of createFormatElements(format, edit.root.ownerDocument).reverse()) {
    edit.wrapNodes([inner], element)
    inner = element
  }
}

/** Verschiebt die Geschwister vor und nach `node` in eigene Kopien des Elternelements. */
function isolateInParent(edit: Edit, node: Node, parent: Element): void {
  const siblings = [...parent.childNodes]
  const index = siblings.indexOf(node as ChildNode)
  const outer = parentOf(parent)
  const move = (nodes: Node[], before: Node | null) => {
    if (nodes.length === 0) return
    const clone = parent.cloneNode(false)
    edit.insertNode(clone, outer, before)
    for (const sibling of nodes) edit.moveNode(sibling, clone, null)
  }
  move(siblings.slice(0, index), parent)
  move(siblings.slice(index + 1), parent.nextSibling)
}

/** Bereich über den ganzen Inhalt eines Elements. */
export function rangeOfContents(element: Node): PointRange {
  return {
    start: { node: element, offset: 0 },
    end: { node: element, offset: element.childNodes.length },
  }
}

/** Wie `rangeOfContents`, aber ohne innere Blöcke (Unterliste eines Listenpunkts). */
export function rangeOfOwnContents(block: Element): PointRange {
  const inner = [...block.childNodes].findIndex(isBlock)
  const range = rangeOfContents(block)
  return inner === -1 ? range : { ...range, end: { node: block, offset: inner } }
}

/** Absätze (innerste Blöcke mit Text), die der Bereich berührt. */
export function blocksInRange(root: HTMLElement, { start, end }: PointRange): Element[] {
  const range = new Range()
  range.setStart(start.node, start.offset)
  range.setEnd(end.node, end.offset)
  const blocks: Element[] = []
  const visit = (element: Element) => {
    if (!range.intersectsNode(element)) return
    const inner = [...element.children].filter((child) => isBlock(child))
    if (element !== root && inner.length === 0 && (!isTableStructure(element) || isCell(element))) {
      blocks.push(element)
      return
    }
    // Listenpunkt mit Unterliste: sein eigener Text zählt als Absatz
    const ownText = [...element.childNodes].filter((child) => !isBlock(child))
    if (element instanceof HTMLLIElement && ownText.some((child) => range.intersectsNode(child))) {
      blocks.push(element)
    }
    for (const child of inner) visit(child)
  }
  visit(root)
  return blocks
}

const isTableStructure = (element: Element) =>
  /^(TABLE|TBODY|THEAD|TFOOT|TR|COL|COLGROUP|CAPTION|HR|UL|OL|DL)$/.test(element.tagName)
