import { deleteRange, firstCaretPoint } from '../editing/delete-range'
import { closestBlock, isText } from '../editing/dom'
import type { Edit } from '../editing/edit'
import type { Point } from '../editing/selection'
import { itemOf, toggleList } from './lists'

export type AutoFormat =
  | { kind: 'list'; list: 'number' | 'bullet'; start: number }
  /** Die letzten `length` Zeichen vor dem Cursor werden zu `text` */
  | { kind: 'replace'; length: number; text: string }

/** Hier bleibt Getipptes, wie es ist: Code und Links */
const LITERAL = 'pre, code, kbd, tt, a'
const NUMBER = /^(\d{1,3})\.[ \u00a0]$/
const BULLET = /^[-*][ \u00a0]$/

/** Die gängigsten getippten Smileys; die Emojis sind dieselben wie im Menü «Emoji». */
const SMILEYS: Record<string, string> = {
  ':)': '🙂',
  ':-)': '🙂',
  ';)': '😉',
  ';-)': '😉',
  ':D': '😀',
  ':-D': '😀',
  ':(': '🙁',
  ':-(': '🙁',
  ":'(": '😢',
  ':P': '😜',
  ':-P': '😜',
  ':p': '😜',
  ':O': '😮',
  ':-O': '😮',
  ':o': '😮',
  ':|': '😐',
  ':-|': '😐',
  ':/': '😕',
  ':-/': '😕',
  ':*': '😘',
  ':-*': '😘',
}
const SMILEY_ENDS = new Set(Object.keys(SMILEYS).map((smiley) => smiley.slice(-1)))
const SMILEY_LENGTHS = [3, 2]

/** Text vom Anfang des Absatzes bis zum Cursor */
function textBefore(block: Node, caret: Point): Range {
  const range = new Range()
  range.setStart(block, 0)
  range.setEnd(caret.node, caret.offset)
  return range
}

/**
 * Ein Smiley gilt nur für sich: am Anfang des Absatzes oder nach einem Leerzeichen. So bleiben
 * «(Beispiel:)» und «https://» stehen.
 */
function smileyAt(root: Element, caret: Point): AutoFormat | null {
  if (!isText(caret.node)) return null
  const inNode = caret.node.data.slice(0, caret.offset)
  const inBlock = textBefore(closestBlock(caret.node, root), caret).toString()
  for (const length of SMILEY_LENGTHS) {
    const text = SMILEYS[inNode.slice(-length)]
    const lead = inBlock.slice(-length - 1, -length)
    if (text && inNode.length >= length && (inBlock.length === length || /\s/.test(lead))) {
      return { kind: 'replace', length, text }
    }
  }
  return null
}

/**
 * Was das eben getippte Zeichen auslöst; `caret` steht direkt dahinter. «1. » und «- » am
 * Anfang eines Absatzes beginnen eine Liste, «->» wird zum Pfeil, «:)» zum Emoji.
 */
export function autoFormatAt(root: Element, caret: Point, typed: string): AutoFormat | null {
  if (typed !== ' ' && typed !== '>' && !SMILEY_ENDS.has(typed)) return null
  const element = caret.node instanceof Element ? caret.node : caret.node.parentElement
  const literal = element?.closest(LITERAL)
  if (!element || (literal && literal !== root && root.contains(literal))) return null

  if (typed === '>') {
    if (!isText(caret.node)) return null
    const before = caret.node.data.slice(0, caret.offset)
    return /(^|[^-<])->$/.test(before) ? { kind: 'replace', length: 2, text: '→' } : null
  }
  if (typed !== ' ') return smileyAt(root, caret)

  const block = closestBlock(caret.node, root)
  if (!(block instanceof HTMLParagraphElement || block instanceof HTMLDivElement)) return null
  if (block === root || itemOf(block, root)) return null
  const start = textBefore(block, caret)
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
  if (format.kind === 'replace') {
    if (!isText(caret.node)) return
    const from = caret.offset - format.length
    edit.replaceText(caret.node, from, format.length, format.text)
    edit.setCaret({ node: caret.node, offset: from + format.text.length })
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
