import { createFormatElements, readInlineFormat } from '../format/inline-format'
import { deleteRange, ensurePlaceholder, isBlank, isPaddingBreak } from './delete-range'
import {
  adjacentLeaf,
  closestBlock,
  isAtomic,
  isBlock,
  isBreak,
  isText,
  parentOf,
  pointAfter,
} from './dom'
import type { Edit } from './edit'
import { insertParagraph, prepareCaret } from './insert'
import { isSamePoint, toRange } from './selection'

/** Eigenes Format der Zwischenablage: Kopien aus dem Editor behalten ihre Gestaltung. */
export const OWN_CLIPBOARD_TYPE = 'application/x-mail-editor-html'

const DROPPED =
  'script, style, meta, link, title, head, object, embed, iframe, form input, select, textarea, button, svg, video, audio, template, noscript'

const SAFE_LINK = /^(https?:|mailto:|tel:)/i

/**
 * Bereinigt HTML aus fremden Programmen: Struktur (Absätze, Listen, Tabellen, Links) und
 * Auszeichnung (fett, kursiv …) bleiben, Schrift, Grösse und Farben fallen weg.
 * Mit `keepLook` bleiben auch Schrift, Farben, Rahmen und Ausrichtung der Quelle.
 */
export function cleanClipboardHtml(html: string, keepLook = false): DocumentFragment {
  const doc = new DOMParser().parseFromString(withoutOfficeComments(html), 'text/html')
  if (keepLook) inlineStylesheets(doc)
  for (const element of doc.querySelectorAll(DROPPED)) element.remove()
  for (const element of doc.querySelectorAll<HTMLElement>('[style]')) {
    if (/display:\s*none|mso-hide:\s*all/i.test(element.getAttribute('style') ?? '')) {
      element.remove()
    }
  }
  convertWordLists(doc)
  const result = document.createDocumentFragment()
  cleanInto(doc.body, result, keepLook)
  return result
}

/** Excel und LibreOffice gestalten über <style>; in der Mail zählt nur das `style`-Attribut. */
function inlineStylesheets(doc: Document): void {
  const found = new Map<HTMLElement, Map<string, string>>()
  for (const { textContent } of doc.querySelectorAll('style')) {
    const sheet = new CSSStyleSheet()
    sheet.replaceSync((textContent ?? '').replace(/<!--|-->/g, ''))
    for (const rule of sheet.cssRules) {
      if (!(rule instanceof CSSStyleRule)) continue
      for (const element of doc.querySelectorAll<HTMLElement>(rule.selectorText)) {
        const styles = found.get(element) ?? new Map<string, string>()
        for (const name of rule.style) styles.set(name, rule.style.getPropertyValue(name))
        found.set(element, styles)
      }
    }
  }
  for (const [element, styles] of found) {
    for (const [name, value] of styles) {
      if (!element.style.getPropertyValue(name)) element.style.setProperty(name, value)
    }
  }
}

const TEXT_LOOK = ['color', 'font-family', 'font-size', 'font-weight', 'font-style', 'text-align']
const BOX_LOOK = ['background-color', 'vertical-align', 'width', 'white-space']
const SIDES = ['top', 'right', 'bottom', 'left']
const CELL_LOOK = [
  ...TEXT_LOOK,
  ...BOX_LOOK,
  ...SIDES.flatMap((side) => [
    `padding-${side}`,
    ...['width', 'style', 'color'].map((part) => `border-${side}-${part}`),
  ]),
]

/** Übernimmt Aussehen aus `style` und den alten Attributen; alles andere (position …) nicht. */
function copyLook(source: HTMLElement, copy: HTMLElement): void {
  const isCell = /^(TD|TH)$/.test(source.tagName)
  const isTable = source.tagName === 'TABLE'
  const attributes: [string, string][] = [
    ['bgcolor', 'background-color'],
    ['align', 'text-align'],
    ['valign', 'vertical-align'],
  ]
  for (const [attribute, property] of attributes) {
    const value = source.getAttribute(attribute)
    if (value && (isCell || attribute !== 'align')) copy.style.setProperty(property, value)
  }
  const width = source.getAttribute('width')
  if (isCell && width)
    copy.style.width = /%$/.test(width) ? width : `${Number.parseInt(width, 10)}px`
  for (const name of isCell || isTable ? CELL_LOOK : [...TEXT_LOOK, 'background-color']) {
    const value = source.style.getPropertyValue(name)
    if (value) copy.style.setProperty(name, value)
  }
  if (isTable) copy.style.borderCollapse = 'collapse'
  if (copy.getAttribute('style') === '') copy.removeAttribute('style')
}

/** Word packt Ausweichinhalt in bedingte Kommentare. */
const withoutOfficeComments = (html: string) =>
  html.replace(/<!--\[if[\s\S]*?<!\[endif\]-->/gi, '').replace(/<!\[(if|endif)[^>]*>/gi, '')

const BLOCK_MAP: Record<string, string> = {
  P: 'p',
  H1: 'h1',
  H2: 'h2',
  H3: 'h3',
  H4: 'h3',
  H5: 'h3',
  H6: 'h3',
  UL: 'ul',
  OL: 'ol',
  LI: 'li',
  BLOCKQUOTE: 'blockquote',
  PRE: 'pre',
  HR: 'hr',
  TABLE: 'table',
  TBODY: 'tbody',
  THEAD: 'tbody',
  TFOOT: 'tbody',
  TR: 'tr',
  TD: 'td',
  TH: 'th',
}

function cleanInto(source: Node, target: Node, keepLook: boolean): void {
  for (const node of [...source.childNodes]) {
    if (isText(node)) cleanText(node, target, keepLook)
    else if (node instanceof Element) cleanElement(node, target, keepLook)
  }
}

function cleanText(node: Text, target: Node, keepLook: boolean): void {
  const inPre = node.parentElement?.closest('pre') !== null && node.parentElement !== null
  const text = inPre ? node.data : node.data.replace(/[ \t\n\r\f]+/g, ' ')
  if (!text || (text === ' ' && !isInlineContext(node))) return
  const format = readInlineFormat(node)
  const inHeading = /^H[1-6]$/.test((target as Element).tagName ?? '')
  const elements = createFormatElements(
    {
      ...format,
      bold: format.bold && !inHeading,
      link: format.link && SAFE_LINK.test(format.link) ? format.link : null,
      styles: keepLook ? format.styles : {},
    },
    document,
  )
  let outer: Node = document.createTextNode(text)
  for (const element of elements.reverse()) {
    element.append(outer)
    outer = element
  }
  target.appendChild(outer)
}

/** Leerraum zwischen Blöcken ist nur Einrückung im Quelltext. */
function isInlineContext(node: Text): boolean {
  const beside = (sibling: Node | null) => sibling !== null && !isBlock(sibling)
  return beside(node.previousSibling) && beside(node.nextSibling)
}

function cleanElement(element: Element, target: Node, keepLook: boolean): void {
  if (element instanceof HTMLBRElement) {
    if (!element.classList.contains('Apple-interchange-newline')) {
      target.appendChild(document.createElement('br'))
    }
    return
  }
  if (element instanceof HTMLImageElement) {
    const src = element.getAttribute('src') ?? ''
    if (!src.startsWith('data:image/')) return
    const image = document.createElement('img')
    image.src = src
    image.alt = element.alt
    target.appendChild(image)
    return
  }
  if (isAtomic(element) && element.tagName !== 'HR') return

  const isPlainBlock = element.tagName === 'DIV' && ![...element.children].some(isBlock)
  const tag = isPlainBlock ? 'p' : BLOCK_MAP[element.tagName]
  // Absätze in Zellen und Listenpunkten: nur der Inhalt, getrennt durch Zeilenumbrüche
  const inner = tag === 'p' && /^(LI|TD|TH)$/.test((target as Element).tagName ?? '')
  if (!tag || inner) {
    if (inner && target.hasChildNodes()) target.appendChild(document.createElement('br'))
    cleanInto(element, target, keepLook)
    return
  }
  const copy = document.createElement(tag)
  for (const name of ['colspan', 'rowspan', 'start']) {
    const value = element.getAttribute(name)
    if (value && Number(value) > 1) copy.setAttribute(name, value)
  }
  if (keepLook && element instanceof HTMLElement) copyLook(element, copy)
  cleanInto(element, copy, keepLook)
  // Leere Absätze aus Word (&nbsp;) bleiben als Leerzeile, ganz leere Elemente nicht
  if (/^(p|h[1-3])$/.test(tag)) {
    if (!copy.hasChildNodes()) return
    if ((copy.textContent ?? '').trim() === '' && !copy.querySelector('img')) {
      copy.replaceChildren(document.createElement('br'))
    }
  }
  if (/^(ul|ol|table|tr)$/.test(tag) && !copy.hasChildNodes()) return
  target.appendChild(copy)
}

/** Word schreibt Listen als Absätze mit `mso-list`; daraus werden echte Listen. */
function convertWordLists(doc: Document): void {
  let stack: { level: number; list: Element }[] = []
  let previous: Element | null = null
  for (const paragraph of doc.querySelectorAll<HTMLElement>('p')) {
    const level = Number(
      /mso-list:[^;"]*level(\d)/i.exec(paragraph.getAttribute('style') ?? '')?.[1],
    )
    if (!level) {
      stack = []
      continue
    }
    const marker = [...paragraph.querySelectorAll<HTMLElement>('span')].find((span) =>
      /mso-list:\s*ignore/i.test(span.getAttribute('style') ?? ''),
    )
    const ordered = /^\s*[\da-z]+[.)]/i.test(marker?.textContent ?? '')
    marker?.remove()
    if (stack.length > 0 && paragraph.previousElementSibling !== previous) stack = []
    while ((stack.at(-1)?.level ?? 0) > level) stack.pop()
    if ((stack.at(-1)?.level ?? 0) < level) {
      const list = doc.createElement(ordered ? 'ol' : 'ul')
      const parentItem = stack.at(-1)?.list.lastElementChild
      if (parentItem) parentItem.append(list)
      else {
        paragraph.before(list)
        previous = list
      }
      stack.push({ level, list })
    }
    const item = doc.createElement('li')
    item.append(...paragraph.childNodes)
    stack.at(-1)?.list.append(item)
    paragraph.remove()
  }
}

/** Fügt Inhalt am Cursor ein bzw. ersetzt die Markierung. Der Cursor steht danach dahinter. */
export function insertFragment(edit: Edit, fragment: DocumentFragment): void {
  if (!edit.selection) return
  const range = toRange(edit.selection)
  if (!isSamePoint(range.start, range.end)) deleteRange(edit, range)
  prepareCaret(edit)

  const blocks = groupIntoBlocks(fragment)
  const [only] = blocks
  if (!only) return
  if (blocks.length === 1 && isParagraph(only)) {
    insertInline(edit, [...only.childNodes])
    return
  }
  const container = closestBlock(edit.selection.anchor.node, edit.root)
  if (/^(TD|TH|LI|PRE)$/.test((container as Element).tagName)) {
    insertInline(edit, flatten(blocks))
    return
  }
  insertBlocks(edit, blocks)
}

const isParagraph = (node: Node): node is Element => node instanceof HTMLParagraphElement

/** Loser Text wird zu Absätzen, damit nur Blöcke übrig bleiben. */
function groupIntoBlocks(fragment: DocumentFragment): Element[] {
  const blocks: Element[] = []
  let open: Element | null = null
  for (const node of [...fragment.childNodes]) {
    if (isBlock(node)) {
      open = null
      blocks.push(node)
    } else {
      if (!open) {
        open = document.createElement('p')
        blocks.push(open)
      }
      open.append(node)
    }
  }
  return blocks
}

/** Für Zellen und Listenpunkte: Absätze werden Zeilen, Listen und Tabellen bleiben. */
function flatten(blocks: Element[]): Node[] {
  return blocks.flatMap((block, index) => {
    const keep = /^(UL|OL|TABLE|HR)$/.test(block.tagName)
    const nodes: Node[] = keep ? [block] : [...block.childNodes]
    const previous = blocks[index - 1]
    const needsBreak = previous && !keep && !/^(UL|OL|TABLE|HR)$/.test(previous.tagName)
    return needsBreak ? [document.createElement('br'), ...nodes] : nodes
  })
}

function insertInline(edit: Edit, nodes: Node[]): void {
  const anchor = edit.selection?.anchor
  const last = nodes.at(-1)
  if (!anchor || !last) return
  let parent: Node
  let before: Node | null
  if (isText(anchor.node)) {
    parent = parentOf(anchor.node)
    const tail = edit.splitText(anchor.node, anchor.offset)
    before = tail ?? (anchor.offset === 0 ? anchor.node : anchor.node.nextSibling)
  } else {
    parent = anchor.node
    before = anchor.node.childNodes[anchor.offset] ?? null
  }
  for (const node of nodes) {
    node.parentNode?.removeChild(node)
    edit.insertNode(node, parent, before)
  }
  edit.setCaret(isText(last) ? { node: last, offset: last.length } : pointAfter(last))
  const next = adjacentLeaf(pointAfter(last), edit.root, 'after')
  if (!isBreak(last) && isPaddingBreak(edit, next)) edit.removeNode(next)
}

function insertBlocks(edit: Edit, blocks: Element[]): void {
  const { root } = edit
  insertParagraph(edit)
  const right = closestBlock(edit.selection?.anchor.node ?? root, root)
  if (right === root) {
    insertInline(edit, blocks)
    return
  }
  const parent = parentOf(right)
  const left = right.previousSibling
  let reference: Node = right
  const queue = [...blocks]
  // Erster Absatz schliesst an den Text davor an
  const [first] = queue
  if (
    first &&
    isParagraph(first) &&
    isBlock(left) &&
    !isBlank(left) &&
    /^(P|DIV)$/.test(left.tagName)
  ) {
    queue.shift()
    for (const node of [...first.childNodes]) {
      first.removeChild(node)
      edit.insertNode(node, left, null)
    }
  }
  let last: Element | null = null
  for (const block of queue) {
    block.remove()
    edit.insertNode(block, parent, reference)
    ensureCells(edit, block)
    last = block
  }
  if (isBlock(left) && isBlank(left)) edit.removeNode(left)
  // Der letzte Absatz nimmt den Text danach auf
  if (last && isParagraph(last)) {
    const end = last.lastChild
    reference = last
    edit.setCaret(end ? pointAfter(end) : { node: last, offset: 0 })
    if (!isBlank(right)) edit.moveChildren(right, last, null)
    edit.removeNode(right)
  }
}

function ensureCells(edit: Edit, block: Element): void {
  for (const cell of block.querySelectorAll('td, th')) ensurePlaceholder(edit, cell)
}
