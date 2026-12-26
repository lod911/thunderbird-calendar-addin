import { deleteRange } from './delete-range'
import { hasVisibleContent } from './dom'
import { Edit } from './edit'
import {
  type InsertedText,
  insertLineBreak,
  insertParagraph,
  insertPlainText,
  insertText,
} from './insert'
import { operationsFromMutations } from './mutation-operations'
import { normalizeTouched } from './normalize'
import { applyOperation, invertOperation, type Operation } from './operations'
import {
  isSamePoint,
  type PointRange,
  readSelection,
  type SelectionState,
  toRange,
  writeSelection,
} from './selection'

/** Eine abgeschlossene, umkehrbare Änderung am eigenen Text. */
export interface Transaction {
  operations: readonly Operation[]
  selectionBefore: SelectionState | null
  selectionAfter: SelectionState | null
  /** Auslöser: `inputType` der Eingabe, Name des Befehls oder 'native' */
  source: string
}

/** Stellen, an denen der Editor Eingaben selbst behandelt oder ergänzt */
export interface InputHooks {
  /** Vor jeder Eingabe; true = erledigt */
  handleInput?(event: InputEvent, range: PointRange): boolean
  /** Nach getipptem Text, in derselben Transaktion (z. B. vorgemerktes Zeichenformat) */
  textInserted?(edit: Edit, inserted: InsertedText): void
  /** Nach getipptem Text (nicht nach Einfügen); der Schritt ist schon abgeschlossen */
  textTyped?(text: string): void
  /** Vor dem Abschluss jeder Transaktion: abhängige Inhalte nachführen (Summen, Codefarben) */
  finish?(edit: Edit, source: string): void
}

const OBSERVED: MutationObserverInit = {
  subtree: true,
  childList: true,
  characterData: true,
  characterDataOldValue: true,
  attributes: true,
  attributeOldValue: true,
}

/**
 * Bearbeitungsbereich: Jede Änderung am eigenen Text läuft als Transaktion.
 * Eingaben werden vor dem Browser abgefangen (`beforeinput`) und selbst ausgeführt.
 * Was sich nicht abfangen lässt, wird beobachtet und nachträglich aufgezeichnet.
 */
export class EditingArea {
  private readonly observer: MutationObserver
  private readonly listeners = new AbortController()
  private nativeRecords: MutationRecord[] = []
  private nativeSelectionBefore: SelectionState | null = null
  private composing = false

  constructor(
    readonly root: HTMLElement,
    private readonly onTransaction: (transaction: Transaction) => void = () => undefined,
    private readonly hooks: InputHooks = {},
  ) {
    this.observer = new MutationObserver((records) => {
      this.nativeRecords.push(...records)
      if (!this.composing) this.recordNativeChanges()
    })
    this.observer.observe(root, OBSERVED)

    const { signal } = this.listeners
    root.addEventListener('beforeinput', (event) => this.handleBeforeInput(event), { signal })
    root.addEventListener(
      'compositionstart',
      () => {
        this.recordNativeChanges()
        this.nativeSelectionBefore = readSelection(root)
        this.composing = true
      },
      { signal },
    )
    root.addEventListener(
      'compositionend',
      () => {
        this.composing = false
        this.recordNativeChanges()
      },
      { signal },
    )
  }

  get html(): string {
    return this.root.innerHTML
  }

  /** Ersetzt den ganzen Inhalt; das ist keine Transaktion (Laden). */
  load(html: string): void {
    this.root.innerHTML = html
    this.observer.takeRecords()
    this.nativeRecords = []
  }

  destroy(): void {
    this.listeners.abort()
    this.observer.disconnect()
  }

  /** Führt `change` als eine Transaktion aus. Null, wenn sich nichts geändert hat. */
  transact(source: string, change: (edit: Edit) => void): Transaction | null {
    this.recordNativeChanges()
    const before = readSelection(this.root)
    return this.complete(new Edit(this.root, before), source, before, change)
  }

  /**
   * Führt `change` nur probeweise aus (Live-Vorschau): ohne Meldung und Verlauf.
   * Die Rückgabe muss mit `revert` zurückgenommen werden, bevor etwas anderes passiert.
   */
  tryOut(change: (edit: Edit) => void): Transaction | null {
    this.recordNativeChanges()
    const before = readSelection(this.root)
    return this.complete(new Edit(this.root, before), 'preview', before, change)
  }

  /** Macht eine Transaktion ungeschehen (die zuletzt ausgeführte zuerst). */
  revert({ operations, selectionBefore }: Transaction): void {
    this.replayAll([...operations].reverse().map(invertOperation), selectionBefore)
  }

  /** Führt eine zurückgenommene Transaktion erneut aus. */
  reapply({ operations, selectionAfter }: Transaction): void {
    this.replayAll(operations, selectionAfter)
  }

  private replayAll(operations: readonly Operation[], selection: SelectionState | null): void {
    this.recordNativeChanges()
    for (const operation of operations) applyOperation(operation)
    this.observer.takeRecords()
    if (selection) writeSelection(this.root, selection)
  }

  private complete(
    edit: Edit,
    source: string,
    selectionBefore: SelectionState | null,
    change?: (edit: Edit) => void,
  ): Transaction | null {
    try {
      change?.(edit)
      normalizeTouched(edit)
      if (edit.operations.length > 0 && source !== 'preview' && this.hooks.finish) {
        this.hooks.finish(edit, source)
        normalizeTouched(edit)
      }
    } catch (error) {
      // Halbe Änderungen dürfen nicht stehen bleiben
      for (const operation of [...edit.operations].reverse()) {
        applyOperation(invertOperation(operation))
      }
      this.observer.takeRecords()
      throw error
    }
    this.observer.takeRecords()
    if (edit.selection) writeSelection(this.root, edit.selection)
    if (edit.operations.length === 0) return null
    const transaction: Transaction = {
      operations: edit.operations,
      selectionBefore,
      selectionAfter: edit.selection,
      source,
    }
    if (source !== 'preview') this.onTransaction(transaction)
    return transaction
  }

  private recordNativeChanges(): void {
    const records = [...this.nativeRecords, ...this.observer.takeRecords()].filter(
      // Attribute des Bereichs selbst gehören nicht zum Inhalt
      ({ type, target }) => !(type === 'attributes' && target === this.root),
    )
    this.nativeRecords = []
    const operations = operationsFromMutations(records)
    const before = this.nativeSelectionBefore
    this.nativeSelectionBefore = null
    if (operations.length === 0) return
    const edit = new Edit(this.root, readSelection(this.root))
    edit.adopt(operations)
    this.complete(edit, 'native', before)
  }

  private handleBeforeInput(event: InputEvent): void {
    // Eingabemethoden (IME, Tottasten) lassen sich nicht abbrechen: beobachten statt ausführen
    if (event.isComposing || !event.cancelable) {
      this.nativeSelectionBefore ??= readSelection(this.root)
      return
    }
    event.preventDefault()
    const range = this.targetRange(event)
    if (!range || this.hooks.handleInput?.(event, range)) return
    const { inputType } = event
    const replaceWith = (insert: (edit: Edit) => void) =>
      this.transact(inputType, (edit) => {
        if (!isSamePoint(range.start, range.end)) deleteRange(edit, range)
        else edit.setCaret(range.start)
        insert(edit)
      })
    const text = event.data ?? event.dataTransfer?.getData('text/plain') ?? ''

    switch (inputType) {
      case 'insertText':
      case 'insertReplacementText':
        replaceWith((edit) => {
          const inserted = insertText(edit, text)
          if (inserted && inputType === 'insertText') this.hooks.textInserted?.(edit, inserted)
        })
        if (inputType === 'insertText') this.hooks.textTyped?.(text)
        return
      case 'insertFromPaste':
      case 'insertFromDrop':
      case 'insertFromYank':
      case 'insertFromPasteAsQuotation':
        // Formatierten Inhalt behandelt der Editor (handleInput)
        replaceWith((edit) => insertPlainText(edit, text))
        return
      case 'insertParagraph':
        replaceWith(insertParagraph)
        return
      case 'insertLineBreak':
        replaceWith(insertLineBreak)
        return
      default:
        if (inputType.startsWith('delete')) this.deleteInput(inputType, range)
      // Alles andere (Format, Verlauf) übernehmen eigene Befehle
    }
  }

  private deleteInput(inputType: string, range: PointRange): void {
    const line = adjacentRule(range, inputType.endsWith('Forward') ? 'after' : 'before')
    if (line) this.transact(inputType, (edit) => edit.removeNode(line))
    else if (!isSamePoint(range.start, range.end)) {
      this.transact(inputType, (edit) => deleteRange(edit, range))
    }
  }

  private targetRange(event: InputEvent): PointRange | null {
    const [target] = event.getTargetRanges()
    if (target) {
      return {
        start: { node: target.startContainer, offset: target.startOffset },
        end: { node: target.endContainer, offset: target.endOffset },
      }
    }
    const selection = readSelection(this.root)
    return selection && toRange(selection)
  }
}

/**
 * Trennlinie direkt neben dem Cursor. Rückwärts meldet Gecko nur die Stelle zwischen Linie
 * und Absatz, vorwärts den Bereich bis in den nächsten Absatz. Beide Male soll nur die
 * Linie verschwinden, ohne die Absätze zusammenzuführen.
 */
function adjacentRule({ start, end }: PointRange, direction: 'before' | 'after'): Element | null {
  const range = new Range()
  range.setStart(start.node, start.offset)
  range.setEnd(end.node, end.offset)
  const contents = range.cloneContents()
  const [covered, ...others] = contents.querySelectorAll('hr')
  if (covered && others.length === 0) {
    covered.remove()
    if (hasVisibleContent(contents)) return null
    const ancestor = range.commonAncestorContainer as Element
    return [...ancestor.querySelectorAll('hr')].find((rule) => range.intersectsNode(rule)) ?? null
  }
  const { node, offset } = direction === 'before' ? start : end
  const neighbor = node.childNodes[direction === 'before' ? offset - 1 : offset]
  return neighbor instanceof HTMLHRElement && !hasVisibleContent(contents) ? neighbor : null
}
