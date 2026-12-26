import { deleteRange, firstCaretPoint } from '../editing/delete-range'
import { closestBlock, isText } from '../editing/dom'
import type { Edit } from '../editing/edit'
import type { Point } from '../editing/selection'
import { itemOf, toggleList } from './lists'

export type AutoFormat =
  { kind: 'list'; list: 'number' | 'bullet'; start: number } | { kind: 'arrow' }

/** Hier bleibt Getipptes, wie es ist: Code und Links */
const LITERAL = 'pre, code, kbd, tt, a'
const NUMBER = /^(\d{1,3})\.[ \u00a0]$/
const BULLET = /^[-*][ \u00a0]$/

/**
 * Was das eben getippte Zeichen auslöst; `caret` steht direkt dahinter. «1. » und «- » am
 * Anfang eines Absatzes beginnen eine Liste, «->» wird zum Pfeil.
 */
export function autoFormatAt(root: Element, caret: Point, typed: string): AutoFormat | null {
  if (typed !== ' ' && typed !== '>') return null
  const element = caret.node instanceof Element ? caret.node : caret.node.parentElement
  const literal = element?.closest(LITERAL)
  if (!element || (literal && literal !== root && root.contains(literal))) return null

  if (typed === '>') {
    if (!isText(caret.node)) return null
    const before = caret.node.data.slice(0, caret.offset)
    return /(^|[^-<])->$/.test(before) ? { kind: 'arrow' } : null
  }

  const block = closestBlock(caret.node, root)
  if (!(block instanceof HTMLParagraphElement || block instanceof HTMLDivElement)) return null
  if (block === root || itemOf(block, root)) return null
  const start = new Range()
  start.setStart(block, 0)
  start.setEnd(caret.node, caret.offset)
  if (start.cloneContents().querySelector('img, br, table')) return null
  const text = start.toString()
  const number = NUMBER.exec(text)
  if (number) return { kind: 'list', list: 'number', start: Number(number[1]) }
  return BULLET.test(text) ? { kind: 'list', list: 'bullet', start: 1 } : null
}

/** Führt aus, was `autoFormatAt` erkannt hat; der Cursor steht noch hinter dem Getippten. */
export function applyAutoFormat(edit: Edit, format: AutoFormat): void {
  const caret = edit.selection?.focus
  if (!caret) return
  if (format.kind === 'arrow') {
    if (!isText(caret.node)) return
    edit.replaceText(caret.node, caret.offset - 2, 2, '→')
    edit.setCaret({ node: caret.node, offset: caret.offset - 1 })
    return
  }
  const block = closestBlock(caret.node, edit.root) as Element
  deleteRange(edit, { start: firstCaretPoint(block), end: caret })
  toggleList(edit, [block], format.list)
  const item = edit.selection && itemOf(edit.selection.anchor.node, edit.root)
  const list = item?.parentElement
  // Nur eine neue Liste zählt ab der getippten Zahl; eine fortgesetzte zählt weiter
  if (list && list.firstElementChild === item && format.list === 'number' && format.start !== 1) {
    edit.setAttribute(list, 'start', String(format.start))
  }
}
