import { isBreak, isText, pointAfter, pointBefore } from '../editing/dom'
import type { Edit } from '../editing/edit'
import type { Point } from '../editing/selection'
import { codeLanguageOf } from './blocks'
import { TOKEN_COLORS, tokenize } from './syntax'

/** Quelltext eines Code-Blocks; `<br>` sind Zeilenumbrüche. */
export function codeText(pre: Element): string {
  let text = ''
  const visit = (node: Node) => {
    if (isText(node)) text += node.data.replaceAll('\u00a0', ' ')
    else if (isBreak(node)) text += '\n'
    else node.childNodes.forEach(visit)
  }
  visit(pre)
  return text
}

/** Stelle im Text (Zeichen) zu einer Stelle im DOM. */
function offsetOf(pre: Element, point: Point): number {
  const range = new Range()
  range.setStart(pre, 0)
  range.setEnd(point.node, point.offset)
  const holder = document.createElement('pre')
  holder.append(range.cloneContents())
  return codeText(holder).length
}

function pointAt(pre: Element, offset: number): Point {
  let left = offset
  let found: Point | null = null
  const visit = (node: Node): boolean => {
    if (isText(node)) {
      if (left <= node.length) {
        found = { node, offset: left }
        return true
      }
      left -= node.length
      return false
    }
    if (isBreak(node)) {
      if (left === 0) {
        found = pointBefore(node)
        return true
      }
      left--
      if (left === 0 && !isText(node.nextSibling)) {
        found = pointAfter(node)
        // Vor gefärbtem Text lieber in ihn hinein
        return !(node.nextSibling instanceof HTMLSpanElement)
      }
      return false
    }
    return [...node.childNodes].some(visit)
  }
  visit(pre)
  return found ?? { node: pre, offset: pre.childNodes.length }
}

/** Färbt einen Code-Block neu ein. Die Farben stehen danach fest im HTML. */
export function highlightCode(edit: Edit, block: Element): void {
  const pre = block.querySelector('pre')
  if (!pre) return
  const desired = document.createElement('pre')
  for (const { kind, text } of tokenize(codeText(pre), codeLanguageOf(block))) {
    text.split('\n').forEach((line, index) => {
      if (index > 0) desired.append(document.createElement('br'))
      if (!line) return
      if (kind === 'plain') {
        desired.append(line)
        return
      }
      const span = document.createElement('span')
      span.setAttribute('style', `color: ${TOKEN_COLORS[kind]};`)
      span.append(line)
      desired.append(span)
    })
  }
  desired.normalize()
  if (!desired.hasChildNodes()) desired.append(document.createElement('br'))
  if (desired.innerHTML === pre.innerHTML.replaceAll('&nbsp;', ' ')) return

  const { selection } = edit
  const inside = (point: Point | undefined) => point !== undefined && pre.contains(point.node)
  const anchor = selection && inside(selection.anchor) ? offsetOf(pre, selection.anchor) : null
  const focus = selection && inside(selection.focus) ? offsetOf(pre, selection.focus) : null
  for (const node of [...pre.childNodes]) edit.removeNode(node)
  for (const node of [...desired.childNodes]) {
    desired.removeChild(node)
    edit.insertNode(node, pre, null)
  }
  if (selection && anchor !== null && focus !== null) {
    edit.selection = { anchor: pointAt(pre, anchor), focus: pointAt(pre, focus) }
  }
}
