import { isFormatElement, isText } from './dom'
import type { Edit } from './edit'

/**
 * Räumt nach einer Transaktion auf: leere Textknoten und leere Format-Elemente
 * entfernen, benachbarte Textknoten und gleiche Format-Elemente zusammenführen.
 * Nur geänderte Stellen, damit fremdes HTML sonst unverändert bleibt.
 */
export function normalizeTouched(edit: Edit): void {
  // Aufräumen kann weitere Elemente berühren (z. B. das Elternelement eines leeren <b>)
  for (let pending = takeTouched(edit); pending.length > 0; pending = takeTouched(edit)) {
    for (const node of pending) {
      if (!edit.root.contains(node)) continue
      normalizeChildren(edit, node)
      if (node !== edit.root && isSuperfluous(node)) edit.removeNode(node)
    }
  }
}

function takeTouched(edit: Edit): Node[] {
  const nodes = [...edit.touched]
  edit.touched.clear()
  return nodes
}

function normalizeChildren(edit: Edit, parent: Node): void {
  let child = parent.firstChild
  while (child) {
    const next: ChildNode | null = child.nextSibling
    if (isSuperfluous(child)) {
      edit.removeNode(child)
      child = next
      continue
    }
    const previous = child.previousSibling
    if (isText(previous) && isText(child)) {
      edit.mergeText(previous, child)
    } else if (
      isFormatElement(previous) &&
      isFormatElement(child) &&
      isSameFormat(previous, child)
    ) {
      edit.moveChildren(child, previous, null)
      edit.removeNode(child)
    }
    child = next
  }
}

function isSuperfluous(node: Node): boolean {
  if (isText(node)) return node.length === 0
  // Mit Kennung kann das Element ein Sprungziel sein
  return (
    isFormatElement(node) &&
    !node.firstChild &&
    !node.hasAttribute('id') &&
    !node.hasAttribute('name')
  )
}

function isSameFormat(a: Element, b: Element): boolean {
  if (a.tagName !== b.tagName || a.attributes.length !== b.attributes.length) return false
  if (a.hasAttribute('id') || a.hasAttribute('name')) return false
  return [...a.attributes].every(({ name, value }) => b.getAttribute(name) === value)
}
