import { indexOfNode, isText, parentOf } from './dom'
import { applyOperation, type Operation } from './operations'
import { caretAt, type Point, type SelectionState } from './selection'

/**
 * Baukasten für eine Transaktion: führt jede Änderung sofort am DOM aus, zeichnet sie
 * als Operation auf und hält die Markierung dabei gültig. Nur hierüber wird der
 * eigene Text verändert.
 */
export class Edit {
  readonly operations: Operation[] = []
  /** Elemente, deren Inhalt sich geändert hat; nur sie werden danach normalisiert */
  readonly touched = new Set<Node>()

  constructor(
    readonly root: HTMLElement,
    public selection: SelectionState | null,
  ) {}

  setCaret(point: Point): void {
    this.selection = caretAt(point)
  }

  /** Ersetzt `length` Zeichen ab `offset`. Gleiches am Anfang und Ende bleibt unberührt. */
  replaceText(node: Text, offset: number, length: number, text: string): void {
    const old = node.data.slice(offset, offset + length)
    let start = 0
    while (start < old.length && start < text.length && old[start] === text[start]) start++
    let end = 0
    const shared = Math.min(old.length, text.length) - start
    while (end < shared && old[old.length - 1 - end] === text[text.length - 1 - end]) end++

    const removed = old.slice(start, old.length - end)
    const inserted = text.slice(start, text.length - end)
    if (!removed && !inserted) return
    const from = offset + start
    this.run({ type: 'replaceText', node, offset: from, removed, inserted })
    this.touched.add(parentOf(node))
    if (removed.length === inserted.length) return
    this.mapPoints((point) => {
      if (point.node !== node || point.offset <= from) return point
      if (point.offset < from + removed.length) return { node, offset: from }
      return { node, offset: point.offset - removed.length + inserted.length }
    })
  }

  insertNode(node: Node, parent: Node, before: Node | null): void {
    const index = before ? indexOfNode(before) : parent.childNodes.length
    this.run({ type: 'insertNode', node, parent, before })
    this.touched.add(parent)
    this.mapPoints((point) =>
      point.node === parent && point.offset > index
        ? { node: parent, offset: point.offset + 1 }
        : point,
    )
  }

  removeNode(node: Node): void {
    const parent = parentOf(node)
    const index = indexOfNode(node)
    this.run({ type: 'removeNode', node, parent, before: node.nextSibling })
    this.touched.add(parent)
    this.mapPoints((point) => {
      if (node.contains(point.node)) return { node: parent, offset: index }
      return point.node === parent && point.offset > index
        ? { node: parent, offset: point.offset - 1 }
        : point
    })
  }

  /** Verschiebt einen Knoten; eine Markierung in seinem Inneren wandert mit. */
  moveNode(node: Node, parent: Node, before: Node | null): void {
    const inside = (point: Point | undefined) => point && node.contains(point.node)
    const previous = this.selection
    this.removeNode(node)
    this.insertNode(node, parent, before)
    if (!this.selection || !previous) return
    this.selection = {
      anchor: inside(previous.anchor) ? previous.anchor : this.selection.anchor,
      focus: inside(previous.focus) ? previous.focus : this.selection.focus,
    }
  }

  /** Umhüllt aufeinanderfolgende Geschwister mit `wrapper` (leeres, nicht eingehängtes Element). */
  wrapNodes(nodes: readonly Node[], wrapper: Element): void {
    const [first] = nodes
    if (!first) return
    this.insertNode(wrapper, parentOf(first), first)
    for (const node of nodes) this.moveNode(node, wrapper, null)
  }

  /** Ersetzt ein Element durch seinen Inhalt. */
  unwrapElement(element: Element): void {
    const parent = parentOf(element)
    this.moveChildren(element, parent, element)
    this.removeNode(element)
  }

  /** Verschiebt alle Kinder; eine Markierung direkt in `from` wandert an die neue Stelle. */
  moveChildren(from: Node, parent: Node, before: Node | null): void {
    const previous = this.selection
    const base = before ? indexOfNode(before) : parent.childNodes.length
    for (const child of [...from.childNodes]) this.moveNode(child, parent, before)
    if (!this.selection || !previous) return
    const relocate = (old: Point, now: Point): Point =>
      old.node === from ? { node: parent, offset: base + old.offset } : now
    this.selection = {
      anchor: relocate(previous.anchor, this.selection.anchor),
      focus: relocate(previous.focus, this.selection.focus),
    }
  }

  /** Teilt einen Textknoten; liefert den hinteren Teil oder null, wenn am Rand nichts zu teilen ist. */
  splitText(node: Text, offset: number): Text | null {
    if (offset <= 0 || offset >= node.length) return null
    const previous = this.selection
    const tail = this.root.ownerDocument.createTextNode(node.data.slice(offset))
    this.replaceText(node, offset, node.length - offset, '')
    this.insertNode(tail, parentOf(node), node.nextSibling)
    if (!this.selection || !previous) return tail
    const relocate = (old: Point, now: Point): Point =>
      old.node === node && old.offset > offset ? { node: tail, offset: old.offset - offset } : now
    this.selection = {
      anchor: relocate(previous.anchor, this.selection.anchor),
      focus: relocate(previous.focus, this.selection.focus),
    }
    return tail
  }

  /** Hängt den Text von `second` an `first` an und entfernt `second`. */
  mergeText(first: Text, second: Text): void {
    const previous = this.selection
    const base = first.length
    const parent = parentOf(second)
    const index = indexOfNode(second)
    this.replaceText(first, base, 0, second.data)
    this.removeNode(second)
    if (!this.selection || !previous) return
    const relocate = (old: Point, now: Point): Point => {
      if (old.node === second) return { node: first, offset: base + old.offset }
      // Stelle genau zwischen den beiden
      if (old.node === parent && old.offset === index) return { node: first, offset: base }
      return now
    }
    this.selection = {
      anchor: relocate(previous.anchor, this.selection.anchor),
      focus: relocate(previous.focus, this.selection.focus),
    }
  }

  setAttribute(element: Element, name: string, value: string | null): void {
    const oldValue = element.getAttribute(name)
    if (oldValue === value) return
    this.run({ type: 'setAttribute', element, name, oldValue, newValue: value })
    if (element !== this.root) this.touched.add(parentOf(element))
  }

  /** Setzt eine CSS-Eigenschaft im `style`-Attribut; null oder '' entfernt sie. */
  setStyle(element: HTMLElement, property: string, value: string | null): void {
    const draft = element.cloneNode(false) as HTMLElement
    draft.style.setProperty(property, value ?? '')
    this.setAttribute(element, 'style', draft.getAttribute('style') || null)
  }

  /** Nimmt Operationen auf, die der Browser selbst bereits ausgeführt hat. */
  adopt(operations: readonly Operation[]): void {
    for (const operation of operations) {
      this.operations.push(operation)
      const parent =
        operation.type === 'replaceText'
          ? operation.node.parentNode
          : operation.type === 'setAttribute'
            ? operation.element.parentNode
            : operation.parent
      if (parent && this.root.contains(parent)) this.touched.add(parent)
    }
  }

  private run(operation: Operation): void {
    applyOperation(operation)
    this.operations.push(operation)
  }

  private mapPoints(map: (point: Point) => Point): void {
    if (!this.selection) return
    const { anchor, focus } = this.selection
    this.selection = { anchor: map(anchor), focus: map(focus) }
  }
}

export const isTextPoint = (point: Point): point is { node: Text; offset: number } =>
  isText(point.node)
