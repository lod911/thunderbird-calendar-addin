import { BLOCK_SELECTOR, blockKindOf } from '../blocks/blocks'
import { closestBlock, isBlock, isCell, isText, isWhitespace } from '../editing/dom'
import type { Edit } from '../editing/edit'
import type { PointRange } from '../editing/selection'
import { blocksInRange, changeInlineFormat, isolateTextNodes } from './apply-inline'
import { replaceElement } from './blocks'
import { PLAIN_FORMAT } from './inline-format'
import { CHECKED, itemOf, leaveList, UNCHECKED } from './lists'

/**
 * Löscht Zeichenformate, Absatzformate, Überschriften und Listen. Es bleiben Text, Links,
 * Bilder, Tabellen und Blöcke (Code, Hinweis-Box …). Absatzformate verlieren nur Absätze, die
 * ganz im Bereich liegen: Was nicht markiert ist, behält sein Aussehen.
 * Gibt die betroffenen Textknoten zurück.
 */
export function clearFormatting(edit: Edit, range: PointRange): Text[] {
  const { root } = edit
  const blocks = blocksInRange(root, range).filter((block) => !isProtected(block))
  const texts = isolateTextNodes(edit, range).filter((text) => !isProtected(text))
  changeInlineFormat(edit, texts, ({ link }) => ({ ...PLAIN_FORMAT, link }))

  const cleared = new Set<Node>(texts)
  const isCleared = (container: Node, owns: (text: Text) => boolean = () => true) =>
    textsOf(container).every((text) => cleared.has(text) || isCheckMark(text) || !owns(text))

  // Vor dem Umbau bestimmen, solange jeder Text noch in seinem Absatz steht
  const paragraphs = blocks.filter((block) =>
    isCleared(block, (text) => closestBlock(text, root) === block),
  )
  const containers = new Set(paragraphs.flatMap((block) => ancestorsOf(block, root)))
  const clearedContainers = [...containers].filter((container) => isCleared(container))
  const items = new Set(paragraphs.map((block) => itemOf(block, root)).filter((item) => !!item))
  const clearedItems = [...items].filter((item) =>
    isCleared(item, (text) => itemOf(text, root) === item),
  )

  for (const block of [...paragraphs, ...clearedContainers]) clearBlock(edit, block)
  for (const item of clearedItems) leaveList(edit, item, true)
  return texts
}

/** Code und Buttons bestehen aus ihrem Aussehen, dort gibt es nichts zu löschen. */
function isProtected(node: Node): boolean {
  const element = node instanceof Element ? node : node.parentElement
  const block = element?.closest(BLOCK_SELECTOR)
  return !!block && /^(code|button|divider)$/.test(blockKindOf(block) ?? '')
}

function textsOf(container: Node): Text[] {
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT)
  const texts: Text[] = []
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (isText(node) && !isWhitespace(node.data) && !isProtected(node)) texts.push(node)
  }
  return texts
}

const isCheckMark = ({ data }: Text) => [UNCHECKED, CHECKED].includes(data.trim())

/** Umgebende Bereiche bis zur Zelle; Tabellen und Listen gehören nicht dazu. */
function ancestorsOf(block: Element, root: Node): Element[] {
  const ancestors: Element[] = []
  for (
    let node = block.parentNode;
    node && node !== root && !isCell(node);
    node = node.parentNode
  ) {
    if (isBlock(node) && !/^(LI|UL|OL|DL)$/.test(node.tagName)) ancestors.push(node)
  }
  return ancestors
}

function clearBlock(edit: Edit, block: Element): void {
  // Zellen behalten ihre Gestaltung, Listenpunkte verschwinden mit ihrer Liste
  if (/^(TD|TH|CAPTION|LI)$/.test(block.tagName)) return
  if (/^(H[1-6]|ADDRESS)$/.test(block.tagName)) {
    replaceElement(edit, block, 'p', null)
  } else if (block.matches('center, blockquote:not([type="cite"])')) {
    replaceElement(edit, block, 'div', null)
  } else {
    for (const name of ['style', 'align']) {
      if (block.hasAttribute(name)) edit.setAttribute(block, name, null)
    }
  }
}
