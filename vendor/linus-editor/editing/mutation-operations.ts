import type { Operation } from './operations'

/**
 * Übersetzt Änderungen, die der Browser selbst gemacht hat, in Operationen. Das betrifft
 * vor allem Eingabemethoden (z. B. Akzente über Tottasten), die sich nicht abfangen lassen.
 */
export function operationsFromMutations(records: readonly MutationRecord[]): Operation[] {
  // Ein Eintrag kennt nur den alten Wert; der neue steht im nächsten Eintrag oder im DOM
  const laterValue = new Map<string, Map<Node, string | null>>()
  const takeNewValue = (key: string, node: Node, current: string | null, old: string | null) => {
    const values = laterValue.get(key) ?? new Map<Node, string | null>()
    laterValue.set(key, values)
    const value = values.has(node) ? (values.get(node) ?? null) : current
    values.set(node, old)
    return value
  }

  const groups = [...records].reverse().map((record): Operation[] => {
    if (record.type === 'characterData') {
      const node = record.target as Text
      const removed = record.oldValue ?? ''
      const inserted = takeNewValue('#text', node, node.data, removed) ?? ''
      return removed === inserted
        ? []
        : [{ type: 'replaceText', node, offset: 0, removed, inserted }]
    }
    if (record.type === 'attributes') {
      const element = record.target as Element
      const name = record.attributeName ?? ''
      const { oldValue } = record
      const newValue = takeNewValue(`@${name}`, element, element.getAttribute(name), oldValue)
      return oldValue === newValue
        ? []
        : [{ type: 'setAttribute', element, name, oldValue, newValue }]
    }
    const { target: parent, nextSibling } = record
    const removed = [...record.removedNodes]
    return [
      ...removed.map(
        (node, index): Operation => ({
          type: 'removeNode',
          node,
          parent,
          before: removed[index + 1] ?? nextSibling,
        }),
      ),
      ...[...record.addedNodes].map(
        (node): Operation => ({ type: 'insertNode', node, parent, before: nextSibling }),
      ),
    ]
  })
  return groups.reverse().flat()
}
