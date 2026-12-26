import { ensurePlaceholder } from '../editing/delete-range'
import { hasVisibleContent, isText, parentOf } from '../editing/dom'
import type { Edit } from '../editing/edit'
import { insertText } from '../editing/insert'
import { replaceElement } from './blocks'

export type ListKind = 'bullet' | 'number' | 'check'

export const UNCHECKED = '☐'
export const CHECKED = '☑'
const CHECK_MARK = /^[☐☑][\u00a0 ]?/

/** Ohne Abstand: Den gibt die Einstellung «Abstand nach einem Absatz» (Stylesheet, Senden) */
const LIST_STYLE = 'padding-left: 28px;'
const NESTED_STYLE = 'margin: 0px; padding-left: 28px;'

/** Nummerierung je Ebene: 1. → a) → i. */
const NUMBER_TYPES = [
  { type: '1', css: 'decimal' },
  { type: 'a', css: 'lower-alpha' },
  { type: 'i', css: 'lower-roman' },
] as const
const BULLET_TYPES = ['disc', 'circle', 'square'] as const

/** Nummerierungen zur Wahl und ihr `type` für Clients, die den Stil nicht lesen (Outlook) */
const NUMBER_TYPE_OF: Record<string, string> = {
  decimal: '1',
  'lower-alpha': 'a',
  'upper-alpha': 'A',
  'lower-roman': 'i',
  'upper-roman': 'I',
}
/** Hier steht das gewählte Zeichen; ohne die Angabe richtet es sich nach der Ebene */
const MARKER_ATTRIBUTE = 'data-marker'
/** Eigenes Zeichen als CSS-Zeichenkette, z. B. `"– "` */
const TEXT_MARKER = /^"(?:[^"\\\n]|\\["\\]){1,8}"$/

/** Eigenes Aufzählungszeichen (ein paar Zeichen Text) in der Schreibweise für `setListMarker`. */
export function markerForText(text: string): string {
  return `"${text.replace(/["\\]/g, '\\$&')} "`
}

function isMarkerFor(kind: ListKind, marker: string): boolean {
  if (kind === 'number') return marker in NUMBER_TYPE_OF
  return (
    kind === 'bullet' && (BULLET_TYPES.some((type) => type === marker) || TEXT_MARKER.test(marker))
  )
}

/** Das gewählte Zeichen bzw. die gewählte Nummerierung; `null`: automatisch nach Ebene. */
export function listMarkerOf(list: Element): string | null {
  const marker = list.getAttribute(MARKER_ATTRIBUTE)
  return marker !== null && isMarkerFor(listKindOf(list), marker) ? marker : null
}

const isList = (node: Node | null): node is HTMLElement =>
  node instanceof HTMLUListElement || node instanceof HTMLOListElement
const isItem = (node: Node | null): node is HTMLLIElement => node instanceof HTMLLIElement

export function listKindOf(list: Element): ListKind {
  if (list instanceof HTMLOListElement) return 'number'
  return (list as HTMLElement).style.listStyleType === 'none' ? 'check' : 'bullet'
}

export function itemOf(node: Node, root: Node): HTMLLIElement | null {
  for (let current: Node | null = node; current && current !== root; current = current.parentNode) {
    if (isItem(current)) return current
    if (current instanceof HTMLTableCellElement) return null
  }
  return null
}

function depthOf(list: Node, root: Node): number {
  let depth = 0
  for (let node = parentOf(list); node !== root && node.parentNode; node = parentOf(node)) {
    if (isList(node)) depth++
  }
  return depth
}

function createList(edit: Edit, kind: ListKind): HTMLElement {
  return edit.root.ownerDocument.createElement(kind === 'number' ? 'ol' : 'ul')
}

/** Aufzählungszeichen und Einzug passend zur Ebene; immer gleich geschrieben. */
function styleList(edit: Edit, list: HTMLElement, kind: ListKind): void {
  const depth = depthOf(list, edit.root)
  const base = depth === 0 ? LIST_STYLE : NESTED_STYLE
  const chosen = list.getAttribute(MARKER_ATTRIBUTE)
  const marker = chosen !== null && isMarkerFor(kind, chosen) ? chosen : null
  if (chosen !== null && marker === null) edit.setAttribute(list, MARKER_ATTRIBUTE, null)
  if (kind === 'number') {
    const automatic = NUMBER_TYPES[depth % NUMBER_TYPES.length] ?? NUMBER_TYPES[0]
    const css = marker ?? automatic.css
    edit.setAttribute(list, 'type', NUMBER_TYPE_OF[css] ?? automatic.type)
    edit.setAttribute(list, 'style', `${base} list-style-type: ${css};`)
  } else {
    const css = kind === 'check' ? 'none' : (marker ?? BULLET_TYPES[depth % BULLET_TYPES.length])
    edit.setAttribute(list, 'style', `${base} list-style-type: ${css};`)
  }
}

/**
 * Wählt Aufzählungszeichen oder Nummerierung einer Liste: `disc`, `circle`, `square` oder ein
 * eigenes Zeichen (`markerForText`) bzw. `decimal`, `lower-alpha`, `upper-alpha`, `lower-roman`,
 * `upper-roman`. `null` richtet sich wieder nach der Ebene. Unpassendes ändert nichts.
 */
export function setListMarker(edit: Edit, list: HTMLElement, marker: string | null): void {
  const kind = listKindOf(list)
  if (marker !== null && !isMarkerFor(kind, marker)) return
  edit.setAttribute(list, MARKER_ATTRIBUTE, marker)
  styleList(edit, list, kind)
}

/** Erste Nummer einer nummerierten Liste; 1 oder `null` nimmt die Angabe weg. */
export function setListStart(edit: Edit, list: HTMLElement, start: number | null): void {
  if (!(list instanceof HTMLOListElement)) return
  const isSet = start !== null && Number.isInteger(start) && start !== 1 && start >= 0
  edit.setAttribute(list, 'start', isSet ? String(start) : null)
}

function restyle(edit: Edit, list: HTMLElement): void {
  styleList(edit, list, listKindOf(list))
  for (const nested of list.querySelectorAll<HTMLElement>('ul, ol')) {
    styleList(edit, nested, listKindOf(nested))
  }
}

/** Schaltet die Liste für die Absätze ein, um oder (wenn alle schon so sind) aus. */
export function toggleList(edit: Edit, blocks: readonly Element[], kind: ListKind): void {
  const items = blocks.map((block) => itemOf(block, edit.root))
  const allSame = items.every((item) => item && listKindOf(parentOf(item) as Element) === kind)
  if (allSame) {
    for (const item of new Set(items)) if (item) leaveList(edit, item, true)
    return
  }
  const converted = new Set<Node>()
  let current: HTMLElement | null = null
  for (const [index, block] of blocks.entries()) {
    const item = items[index]
    if (item) {
      const list = parentOf(item) as HTMLElement
      if (!converted.has(list)) converted.add(convertList(edit, list, kind))
      current = null
      continue
    }
    if (block instanceof HTMLTableCellElement) {
      current = null
      const list = createList(edit, kind)
      const li = edit.root.ownerDocument.createElement('li')
      edit.wrapNodes([...block.childNodes], list)
      edit.wrapNodes([...list.childNodes], li)
      ensurePlaceholder(edit, li)
      finishItem(edit, li, kind)
      styleList(edit, list, kind)
      continue
    }
    const previous = previousElement(block)
    if (!current || previous !== current) {
      current =
        isList(previous) &&
        listKindOf(previous) === kind &&
        previous.parentNode === block.parentNode
          ? previous
          : null
    }
    if (!current) {
      current = createList(edit, kind)
      edit.insertNode(current, parentOf(block), block)
      styleList(edit, current, kind)
    }
    const li = replaceElement(edit, block, 'li', null)
    edit.moveNode(li, current, null)
    finishItem(edit, li, kind)
  }
}

function previousElement(node: Node): Node | null {
  let previous = node.previousSibling
  while (isText(previous) && !previous.data.trim()) previous = previous.previousSibling
  return previous
}

function convertList(edit: Edit, list: HTMLElement, kind: ListKind): HTMLElement {
  const from = listKindOf(list)
  const target = createList(edit, kind)
  edit.insertNode(target, parentOf(list), list)
  edit.moveChildren(list, target, null)
  edit.removeNode(list)
  for (const li of [...target.children]) {
    if (!isItem(li)) continue
    if (from === 'check') removeCheckMark(edit, li)
    finishItem(edit, li, kind)
  }
  styleList(edit, target, kind)
  return target
}

function firstText(node: Node): Text | null {
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT)
  const text = walker.nextNode()
  return isText(text) ? text : null
}

export function checkMarkOf(item: Element): Text | null {
  const text = firstText(item)
  return text && CHECK_MARK.test(text.data) ? text : null
}

function finishItem(edit: Edit, item: HTMLElement, kind: ListKind): void {
  if (kind !== 'check' || checkMarkOf(item)) return
  const mark = edit.root.ownerDocument.createTextNode(`${UNCHECKED}\u00a0`)
  edit.insertNode(mark, item, item.firstChild)
  const br = mark.nextSibling
  if (br instanceof HTMLBRElement && !br.nextSibling) {
    edit.removeNode(br)
    edit.setCaret({ node: mark, offset: mark.length })
  } else if (edit.selection?.anchor.node === item && edit.selection.anchor.offset === 0) {
    edit.setCaret({ node: mark, offset: mark.length })
  }
}

function removeCheckMark(edit: Edit, item: Element): void {
  const text = checkMarkOf(item)
  const mark = text?.data.match(CHECK_MARK)?.[0]
  if (text && mark) edit.replaceText(text, 0, mark.length, '')
  ensurePlaceholder(edit, item)
}

export function toggleCheckMark(edit: Edit, item: Element): void {
  const text = checkMarkOf(item)
  if (!text) return
  edit.replaceText(text, 0, 1, text.data.startsWith(UNCHECKED) ? CHECKED : UNCHECKED)
}

/** Ist der Listenpunkt leer (bis auf das Kästchen einer Checkliste)? */
export function isBlankItem(item: Element): boolean {
  if (item.querySelector('img, table, ul, ol, hr')) return false
  return !(item.textContent ?? '').replace(/[☐☑\s\u00a0]/g, '')
}

/**
 * Nimmt den Punkt aus der Liste: eine Ebene nach aussen, auf oberster Ebene wird er ein
 * Absatz. Mit `fully` immer ganz heraus.
 */
export function leaveList(edit: Edit, item: HTMLLIElement, fully = false): void {
  const list = parentOf(item) as HTMLElement
  const outer = parentOf(list)
  const followers = [...list.childNodes].slice([...list.childNodes].indexOf(item) + 1)
  if (isItem(outer)) {
    // Nachfolgende Punkte bleiben unter dem herausgerückten
    if (followers.some(isItem)) {
      const rest = list.cloneNode(false) as HTMLElement
      edit.insertNode(rest, item, null)
      for (const node of followers) edit.moveNode(node, rest, null)
    }
    edit.moveNode(item, parentOf(outer), outer.nextSibling)
    if (!list.querySelector('li')) edit.removeNode(list)
    restyle(edit, parentOf(item) as HTMLElement)
    if (fully) leaveList(edit, item, true)
    return
  }
  if (listKindOf(list) === 'check') removeCheckMark(edit, item)
  if (followers.some(isItem)) {
    const rest = list.cloneNode(false) as HTMLElement
    edit.insertNode(rest, outer, list.nextSibling)
    for (const node of followers) edit.moveNode(node, rest, null)
  }
  // Innere Listen des Punkts kommen hinter den neuen Absatz
  const nested = [...item.children].filter(isList)
  let before = list.nextSibling
  const paragraph = edit.root.ownerDocument.createElement('p')
  edit.insertNode(paragraph, outer, before)
  before = paragraph.nextSibling
  for (const inner of nested) {
    edit.moveNode(inner, outer, before)
    restyle(edit, inner as HTMLElement)
  }
  edit.moveChildren(item, paragraph, null)
  unwrapInnerParagraphs(edit, paragraph)
  ensurePlaceholder(edit, paragraph)
  edit.removeNode(item)
  if (!list.querySelector('li')) edit.removeNode(list)
}

/** Der erste innere Absatz geht im neuen auf, weitere folgen dahinter: Text verklebt nie. */
function unwrapInnerParagraphs(edit: Edit, paragraph: Element): void {
  const isInner = (node: Node) => node instanceof Element && /^(P|DIV|H[1-6])$/.test(node.tagName)
  const nodes = [...paragraph.childNodes]
  const next = nodes.findIndex(
    (node, index) => isInner(node) && nodes.slice(0, index).some(hasVisibleContent),
  )
  const before = paragraph.nextSibling
  for (const node of next === -1 ? [] : nodes.slice(next)) {
    edit.moveNode(node, parentOf(paragraph), before)
  }
  for (const inner of [...paragraph.children]) if (isInner(inner)) edit.unwrapElement(inner)
}

/** Rückt Punkte eine Ebene ein: Sie werden Unterpunkte des vorherigen. */
export function indentItems(edit: Edit, items: readonly HTMLLIElement[]): boolean {
  let changed = false
  for (const item of items) {
    // Mit eingerücktem Elternpunkt wandert er schon mit
    if (items.some((other) => other !== item && other.contains(item))) continue
    const list = parentOf(item) as HTMLElement
    const previous = item.previousElementSibling
    if (!isItem(previous)) continue
    const last = previous.lastElementChild
    let target = isList(last) ? last : null
    if (!target) {
      target = createList(edit, listKindOf(list))
      // Art vor dem Formatieren erkennbar machen
      if (listKindOf(list) === 'check') target.style.listStyleType = 'none'
      edit.insertNode(target, previous, null)
      styleList(edit, target, listKindOf(list))
    }
    edit.moveNode(item, target, null)
    restyle(edit, target)
    changed = true
  }
  return changed
}

export function outdentItems(edit: Edit, items: readonly HTMLLIElement[]): void {
  for (const item of [...items].reverse()) {
    if (items.some((other) => other !== item && other.contains(item))) continue
    leaveList(edit, item)
  }
}

/** Nach Enter in einer Checkliste: Der neue Punkt beginnt mit einem leeren Kästchen. */
export function startCheckItem(edit: Edit): void {
  const item = edit.selection && itemOf(edit.selection.anchor.node, edit.root)
  if (!item || listKindOf(parentOf(item) as Element) !== 'check' || checkMarkOf(item)) return
  insertText(edit, UNCHECKED)
  const caret = edit.selection?.anchor
  if (!caret || !isText(caret.node)) return
  edit.replaceText(caret.node, caret.offset, 0, '\u00a0')
  edit.setCaret({ node: caret.node, offset: caret.offset + 1 })
}
