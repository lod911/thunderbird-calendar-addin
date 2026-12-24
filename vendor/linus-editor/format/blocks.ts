import { ensurePlaceholder, isBlank, isPaddingBreak } from '../editing/delete-range'
import { isBlock, isBreak, isCell, isText, parentOf } from '../editing/dom'
import type { Edit } from '../editing/edit'
import type { PointRange } from '../editing/selection'
import {
  blocksInRange,
  changeInlineFormat,
  isolateTextNodes,
  rangeOfContents,
} from './apply-inline'

/** Formatvorlage eines Absatzes: gleiche Vorlage = gleiches HTML = gleiches Aussehen. */
export interface ParagraphStyle {
  id: string
  tag: string
  style: string | null
}

export const PARAGRAPH_STYLES: readonly ParagraphStyle[] = [
  { id: 'standard', tag: 'p', style: null },
  {
    id: 'heading1',
    tag: 'h1',
    style: 'margin: 20px 0px 8px; font-size: 20pt; font-weight: bold; line-height: 1.25;',
  },
  {
    id: 'heading2',
    tag: 'h2',
    style: 'margin: 18px 0px 6px; font-size: 15pt; font-weight: bold; line-height: 1.25;',
  },
  {
    id: 'heading3',
    tag: 'h3',
    style: 'margin: 14px 0px 4px; font-size: 12pt; font-weight: bold; line-height: 1.3;',
  },
  { id: 'small', tag: 'p', style: 'margin: 8px 0px; font-size: 9pt; color: #57606a;' },
]

/**
 * Macht aus losem Text (ohne Absatz, mit `<br>` getrennt) im Bereich echte Absätze, damit
 * Absatzformate etwas zum Anfassen haben. Das Aussehen bleibt gleich (kein Abstand).
 */
export function wrapLooseText(edit: Edit, { start, end }: PointRange): void {
  const { root } = edit
  const range = new Range()
  range.setStart(start.node, start.offset)
  range.setEnd(end.node, end.offset)
  for (const line of looseLines(root)) {
    const last = line.at(-1) as Node
    const first = line[0] as Node
    if (!range.intersectsNode(first) && !range.intersectsNode(last)) {
      const covers = line.some((node) => range.intersectsNode(node))
      if (!covers) continue
    }
    const paragraph = root.ownerDocument.createElement('p')
    paragraph.setAttribute('style', 'margin: 0px;')
    edit.wrapNodes(line, paragraph)
    // Das trennende <br> ist im eigenen Absatz überflüssig
    const tail = paragraph.lastChild
    if (line.length > 1 && isPaddingBreak(edit, tail)) edit.removeNode(tail)
  }
}

/** Zeilen aus losen Inline-Knoten direkt im Bereich; das `<br>` am Ende gehört dazu. */
function looseLines(root: Node): Node[][] {
  const lines: Node[][] = []
  let line: Node[] = []
  const close = () => {
    if (line.some((node) => !isText(node) || /[^ \t\n\r\f]/.test(node.data))) lines.push(line)
    line = []
  }
  for (const node of root.childNodes) {
    if (isBlock(node)) close()
    else {
      line.push(node)
      if (isBreak(node)) close()
    }
  }
  close()
  return lines
}

/** Absätze im Bereich; loser Text wird vorher zu Absätzen. */
export function paragraphsInRange(edit: Edit, range: PointRange): Element[] {
  wrapLooseText(edit, range)
  const { selection } = edit
  // wrapLooseText verschiebt nur; Punkte direkt im Wurzelelement liegen neu
  const current =
    range.start.node === edit.root && selection
      ? { start: selection.anchor, end: selection.focus }
      : range
  return blocksInRange(edit.root, ordered(current))
}

function ordered({ start, end }: PointRange): PointRange {
  const range = new Range()
  range.setStart(start.node, start.offset)
  return range.comparePoint(end.node, end.offset) < 0 ? { start: end, end: start } : { start, end }
}

/** Ersetzt ein Element durch eines mit anderem Namen; Inhalt und Markierung bleiben. */
export function replaceElement(
  edit: Edit,
  element: Element,
  tag: string,
  style: string | null,
): HTMLElement {
  const replacement = edit.root.ownerDocument.createElement(tag)
  if (style) replacement.setAttribute('style', style)
  edit.insertNode(replacement, parentOf(element), element)
  edit.moveChildren(element, replacement, null)
  edit.removeNode(element)
  return replacement
}

export function applyParagraphStyle(
  edit: Edit,
  blocks: readonly Element[],
  { tag, style }: ParagraphStyle,
): void {
  for (const block of blocks) {
    // In Zellen und Listenpunkten kommt die Vorlage in einen eigenen Absatz hinein
    const target = /^(P|H[1-6]|DIV|PRE|ADDRESS)$/.test(block.tagName)
      ? replaceElement(edit, block, tag, style)
      : wrapContents(edit, block, tag, style)
    clearTextFormat(edit, target)
  }
}

function wrapContents(edit: Edit, block: Element, tag: string, style: string | null): HTMLElement {
  const inner = edit.root.ownerDocument.createElement(tag)
  if (style) inner.setAttribute('style', style)
  edit.insertNode(inner, block, block.firstChild)
  for (const node of [...block.childNodes].slice(1)) edit.moveNode(node, inner, null)
  ensurePlaceholder(edit, inner)
  return inner
}

/** Schrift, Grösse, Farbe und Fett kommen aus der Vorlage; bewusste Auszeichnung bleibt. */
function clearTextFormat(edit: Edit, block: Element): void {
  changeInlineFormat(edit, isolateTextNodes(edit, rangeOfContents(block)), (format) => {
    const marker = format.styles['background-color']
    const styles: Record<string, string> = marker ? { 'background-color': marker } : {}
    return { ...format, bold: false, styles }
  })
}

/** Passende Vorlage zum Absatz oder null (eigene Formatierung). */
export function paragraphStyleOf(block: Element): ParagraphStyle | null {
  const tag = block.tagName.toLowerCase()
  if (tag === 'p') {
    const size = (block as HTMLElement).style.fontSize
    return PARAGRAPH_STYLES.find(({ id }) => id === (size === '9pt' ? 'small' : 'standard')) ?? null
  }
  return PARAGRAPH_STYLES.find((style) => style.tag === tag) ?? null
}

export type Alignment = 'left' | 'center' | 'right' | 'justify'

export function alignBlocks(edit: Edit, blocks: readonly Element[], align: Alignment): void {
  for (const block of blocks) {
    if (block.hasAttribute('align')) edit.setAttribute(block, 'align', null)
    const isDefault = align === 'left' && !isCell(block)
    edit.setStyle(block as HTMLElement, 'text-align', isDefault ? null : align)
  }
}

export function setLineHeight(edit: Edit, blocks: readonly Element[], value: string): void {
  for (const block of blocks) edit.setStyle(block as HTMLElement, 'line-height', value)
}

/** Abstand vor und nach dem Absatz. */
export function setParagraphSpacing(edit: Edit, blocks: readonly Element[], value: string): void {
  for (const block of blocks) {
    if (isCell(block)) continue
    edit.setStyle(block as HTMLElement, 'margin-top', value)
    edit.setStyle(block as HTMLElement, 'margin-bottom', value)
  }
}

/**
 * Setzt einen eigenen Block (Code, Hinweis-Box, Tabelle …) an die Cursorstelle: nach dem
 * aktuellen Absatz bzw. an die Stelle eines leeren. Danach ist immer eine Zeile frei.
 */
export function insertBlock(edit: Edit, block: Element): void {
  const { root } = edit
  const anchor = edit.selection?.anchor ?? { node: root, offset: root.childNodes.length }
  let container: Node = root
  let reference: Node | null = null
  if (anchor.node === root) {
    reference = root.childNodes[anchor.offset] ?? null
  } else {
    let child = anchor.node
    // Innerhalb einer Zelle bleibt der Block in der Zelle, sonst auf oberster Ebene
    while (parentOf(child) !== root && !isCell(parentOf(child))) child = parentOf(child)
    container = parentOf(child)
    if (isBlock(child) && isBlank(child) && !child.querySelector('table')) {
      reference = child.nextSibling
      edit.removeNode(child)
    } else {
      reference = child.nextSibling
      // Loser Text: erst nach dem Ende der Zeile
      while (!isBlock(child) && reference && !isBlock(reference)) {
        const passed: Node = reference
        reference = reference.nextSibling
        if (isBreak(passed)) break
      }
    }
  }
  edit.insertNode(block, container, reference)
  if (container === root && !isParagraph(block.nextSibling)) {
    const paragraph = root.ownerDocument.createElement('p')
    edit.insertNode(paragraph, root, block.nextSibling)
    ensurePlaceholder(edit, paragraph)
  }
}

const isParagraph = (node: Node | null) =>
  node instanceof Element && /^(P|H[1-6]|DIV|UL|OL)$/.test(node.tagName)
