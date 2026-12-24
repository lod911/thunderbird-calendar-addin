/**
 * Kleinste umkehrbare DOM-Änderungen. Alle Änderungen am eigenen Text bestehen daraus.
 *
 * Operationen halten die Knoten selbst fest, keine Pfade: Rückgängig setzt genau
 * dieselben Knoten wieder ein, darum bleiben auch ältere Operationen gültig.
 */
export type Operation =
  | { type: 'replaceText'; node: Text; offset: number; removed: string; inserted: string }
  | { type: 'insertNode'; node: Node; parent: Node; before: Node | null }
  | { type: 'removeNode'; node: Node; parent: Node; before: Node | null }
  | {
      type: 'setAttribute'
      element: Element
      name: string
      oldValue: string | null
      newValue: string | null
    }

export function invertOperation(operation: Operation): Operation {
  switch (operation.type) {
    case 'replaceText':
      return { ...operation, removed: operation.inserted, inserted: operation.removed }
    case 'insertNode':
      return { ...operation, type: 'removeNode' }
    case 'removeNode':
      return { ...operation, type: 'insertNode' }
    case 'setAttribute':
      return { ...operation, oldValue: operation.newValue, newValue: operation.oldValue }
  }
}

export function applyOperation(operation: Operation): void {
  switch (operation.type) {
    case 'replaceText': {
      const { node, offset, removed, inserted } = operation
      if (node.data.slice(offset, offset + removed.length) !== removed) {
        throw new Error('Operation passt nicht zum Text')
      }
      node.replaceData(offset, removed.length, inserted)
      return
    }
    case 'insertNode':
      // Ein eingehängter Knoten würde still verschoben; das liesse sich nicht umkehren
      if (operation.node.parentNode) throw new Error('Knoten ist bereits eingehängt')
      operation.parent.insertBefore(operation.node, operation.before)
      return
    case 'removeNode':
      if (operation.node.parentNode !== operation.parent) {
        throw new Error('Knoten liegt nicht am erwarteten Ort')
      }
      operation.parent.removeChild(operation.node)
      return
    case 'setAttribute':
      if (operation.newValue === null) operation.element.removeAttribute(operation.name)
      else operation.element.setAttribute(operation.name, operation.newValue)
  }
}
