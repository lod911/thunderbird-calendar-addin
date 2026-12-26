import { highlightCode } from './blocks/highlight'
import { cleanClipboardHtml, insertFragment, OWN_CLIPBOARD_TYPE } from './editing/clipboard'
import { deleteRange, firstCaretPoint, isBlank } from './editing/delete-range'
import { closestBlock, isText, parentOf } from './editing/dom'
import type { Edit } from './editing/edit'
import { EditingArea, type Transaction } from './editing/editing-area'
import { insertParagraph, insertPlainText } from './editing/insert'
import {
  caretAt,
  isSamePoint,
  type PointRange,
  readSelection,
  type SelectionState,
  toRange,
  writeSelection,
} from './editing/selection'
import {
  blocksInRange,
  changeInlineFormat,
  isolateTextNodes,
  rangeOfContents,
  rangeOfOwnContents,
  writeInlineFormat,
} from './format/apply-inline'
import { applyAutoFormat, autoFormatAt } from './format/auto-format'
import { paragraphsInRange } from './format/blocks'
import { clearFormatting } from './format/clear'
import { type InlineFormat, isSameFormat, readInlineFormat } from './format/inline-format'
import {
  indentItems,
  isBlankItem,
  itemOf,
  leaveList,
  outdentItems,
  startCheckItem,
} from './format/lists'
import { History } from './history/history'
import { cellContext, copySelection, cutSelection } from './table/cell-selection'
import { clearCells, recalculate, setCellText } from './table/content'

export interface EditorOptions {
  onChange?(): void
  /** Dateien aus Zwischenablage oder Drag & Drop (Bilder) */
  onFiles?(files: File[]): void
  /** Auch Dateien, die keine Bilder sind, gehen an `onFiles` */
  acceptsAllFiles?: boolean
  /** Tabelleninhalt aus der Zwischenablage; true = erledigt */
  onPasteTable?(editor: Editor, table: HTMLTableElement | string[][], own: boolean): boolean
  /** Beim Tippen «1. » und «- » zu Listen, «->» zum Pfeil und «:)» zum Emoji machen; ohne Angabe: ja */
  autoFormat?(): boolean
}

/**
 * Arten des Einfügens: wie Ctrl+V (Struktur ohne Schrift und Farben), mit dem Aussehen der
 * Quelle, nur Text oder als Tabelle.
 */
export type PasteMode = 'default' | 'source' | 'plain' | 'table'

/** Zuletzt aus einem Editor kopiertes HTML */
let lastCopied = ''

/**
 * Der Editor ohne Oberfläche: Bearbeitungsbereich, Verlauf, Markierung (Text oder Zellen),
 * vorgemerktes Zeichenformat und Live-Vorschau. Befehle arbeiten nur hierüber.
 */
export class Editor {
  readonly area: EditingArea
  readonly history = new History()
  /** Markierte Tabellenzellen; leer = normale Textmarkierung */
  cells: readonly HTMLTableCellElement[] = []
  /** Gewünschte Art für das nächste Einfügen; null = wie Ctrl+V */
  private pasteMode: PasteMode | null = null
  /** Format für den nächsten getippten Text (z. B. Ctrl+B ohne Markierung) */
  private pending: InlineFormat | null = null
  private lastSelection: SelectionState | null = null
  private preview: Transaction | null = null
  private changes = 0
  private readonly listeners = new AbortController()

  constructor(
    readonly root: HTMLElement,
    private readonly options: EditorOptions = {},
  ) {
    this.area = new EditingArea(
      root,
      (transaction) => {
        this.history.record(transaction)
        this.changes++
        this.lastSelection = transaction.selectionAfter ?? this.lastSelection
        this.cells = this.cells.filter((cell) => root.contains(cell))
        this.notify()
      },
      {
        handleInput: (event, range) => this.handleInput(event, range),
        textInserted: (edit, { node, from, to }) => {
          if (!this.pending) return
          const nodes = isolateTextNodes(edit, {
            start: { node, offset: from },
            end: { node, offset: to },
          })
          for (const text of nodes) writeInlineFormat(edit, text, this.pending)
          const last = nodes.at(-1)
          if (last) edit.setCaret({ node: last, offset: last.length })
          this.pending = null
        },
        textTyped: (text) => this.autoFormat(text),
        finish: (edit, source) => updateDependents(edit, source),
      },
    )
    const { signal } = this.listeners
    root.ownerDocument.addEventListener('selectionchange', () => this.selectionChanged(), {
      signal,
    })
    root.addEventListener('copy', (event) => this.copy(event), { signal })
    root.addEventListener('cut', (event) => this.cut(event), { signal })
    // Nicht über beforeinput: Dort fehlt das eigene Format der Zwischenablage
    root.addEventListener(
      'paste',
      (event) => {
        if (!event.clipboardData) return
        event.preventDefault()
        this.paste(event.clipboardData)
      },
      { signal },
    )
  }

  destroy(): void {
    this.listeners.abort()
    this.area.destroy()
  }

  load(html: string): void {
    this.area.load(html)
    this.history.clear()
    this.cells = []
    this.pending = null
    this.changes = 0
    this.lastSelection = null
  }

  get html(): string {
    this.endPreview()
    return this.area.html
  }

  /** Wurde seit dem Laden etwas geändert? */
  get isModified(): boolean {
    return this.changes > 0
  }

  notify(): void {
    this.options.onChange?.()
  }

  focus(): void {
    const { selection } = this
    const isVisible = readSelection(this.root) !== null
    this.root.focus()
    // Nach einem Eingabefeld setzt Firefox den Cursor sonst an den Anfang
    if (selection && !isVisible) writeSelection(this.root, selection)
  }

  // ---- Markierung ----

  /** Aktuelle Markierung; auch, wenn der Fokus gerade in einer Leiste oder einem Dialog ist. */
  get selection(): SelectionState | null {
    const current = readSelection(this.root)
    if (current) return current
    const last = this.lastSelection
    return last && this.root.contains(last.anchor.node) && this.root.contains(last.focus.node)
      ? last
      : null
  }

  get range(): PointRange | null {
    const { selection } = this
    return selection && toRange(selection)
  }

  get isCollapsed(): boolean {
    const { selection } = this
    return !selection || isSamePoint(selection.anchor, selection.focus)
  }

  /** Bereiche, auf die Formatbefehle wirken: markierte Zellen oder die Textmarkierung. */
  get targetRanges(): PointRange[] {
    if (this.cells.length > 0) return this.cells.map(rangeOfContents)
    return this.range ? [this.range] : []
  }

  setCells(cells: readonly HTMLTableCellElement[]): void {
    const same =
      cells.length === this.cells.length && cells.every((cell, i) => cell === this.cells[i])
    if (same) return
    this.cells = cells
    this.notify()
  }

  private selectionChanged(): void {
    const selection = readSelection(this.root)
    if (!selection) return
    const last = this.lastSelection
    const moved =
      !last ||
      !isSamePoint(last.anchor, selection.anchor) ||
      !isSamePoint(last.focus, selection.focus)
    if (!moved) return
    this.pending = null
    this.lastSelection = selection
    this.notify()
  }

  // ---- Ändern ----

  /** Führt einen Befehl als einen Rückgängig-Schritt aus. */
  run(source: string, change: (edit: Edit) => void): Transaction | null {
    this.endPreview()
    if (!readSelection(this.root)) this.focus()
    this.history.seal()
    const transaction = this.area.transact(source, (edit) => {
      edit.selection ??= this.defaultSelection()
      change(edit)
    })
    this.history.seal()
    return transaction
  }

  private defaultSelection(): SelectionState {
    return caretAt({ node: this.root, offset: 0 })
  }

  /** Zeigt eine Änderung nur probeweise; ersetzt eine laufende Vorschau. */
  showPreview(change: (edit: Edit) => void): void {
    this.endPreview()
    this.preview = this.area.tryOut(change)
  }

  endPreview(): void {
    const { preview } = this
    if (!preview) return
    this.preview = null
    this.area.revert(preview)
  }

  undo(): void {
    this.endPreview()
    const step = this.history.takeUndo()
    if (step) this.replay(() => this.area.revert(step), step.selectionBefore)
  }

  redo(): void {
    this.endPreview()
    const step = this.history.takeRedo()
    if (step) this.replay(() => this.area.reapply(step), step.selectionAfter)
  }

  private replay(action: () => void, selection: SelectionState | null): void {
    action()
    this.cells = []
    this.pending = null
    this.changes++
    this.lastSelection = selection ?? this.lastSelection
    this.notify()
  }

  // ---- Zeichenformat ----

  /** Format an der Cursorstelle bzw. am Anfang der Markierung. */
  get inlineFormat(): InlineFormat {
    if (this.pending) return this.pending
    const texts = this.selectedTexts()
    const [first] = texts
    if (!first) return this.formatAtCaret()
    const format = readInlineFormat(first)
    // Ein Schalter gilt nur als aktiv, wenn die ganze Markierung so formatiert ist
    const all = (test: (format: InlineFormat) => boolean) =>
      texts.every((text) => test(readInlineFormat(text)))
    return {
      ...format,
      bold: format.bold && all(({ bold }) => bold),
      italic: format.italic && all(({ italic }) => italic),
      underline: format.underline && all(({ underline }) => underline),
      strike: format.strike && all(({ strike }) => strike),
      code: format.code && all(({ code }) => code),
      script: all(({ script }) => script === format.script) ? format.script : null,
    }
  }

  private formatAtCaret(): InlineFormat {
    const anchor = this.selection?.anchor ?? { node: this.root, offset: 0 }
    // Kindknoten statt Element, damit das Format des Elements selbst mitzählt
    const node = isText(anchor.node)
      ? anchor.node
      : (anchor.node.childNodes[anchor.offset] ?? anchor.node.lastChild ?? anchor.node)
    return readInlineFormat(node)
  }

  /** Textknoten in der Markierung, ohne etwas zu verändern. */
  selectedTexts(): Text[] {
    if (this.cells.length === 0 && this.isCollapsed) return []
    return this.targetRanges.flatMap(({ start, end }) => {
      const range = new Range()
      range.setStart(start.node, start.offset)
      range.setEnd(end.node, end.offset)
      const walker = document.createTreeWalker(this.root, NodeFilter.SHOW_TEXT, (node) =>
        range.intersectsNode(node) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT,
      )
      const texts: Text[] = []
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!isText(node) || !node.data.trim()) continue
        if (node === start.node && start.offset === node.length) continue
        if (node === end.node && end.offset === 0) continue
        texts.push(node)
      }
      return texts
    })
  }

  changeFormat(source: string, change: (format: InlineFormat) => InlineFormat): void {
    if (this.cells.length === 0 && this.isCollapsed) {
      const next = change(this.inlineFormat)
      this.focus()
      this.pending = isSameFormat(next, this.formatAtCaret()) ? null : next
      // Das Ereignis zur letzten Cursorbewegung darf das Vorgemerkte nicht löschen
      this.lastSelection = readSelection(this.root) ?? this.lastSelection
      this.notify()
      return
    }
    this.run(source, (edit) => this.changeFormatIn(edit, change))
  }

  /** Wie `changeFormat`, aber innerhalb einer laufenden Änderung (z. B. Vorschau). */
  changeFormatIn(edit: Edit, change: (format: InlineFormat) => InlineFormat): void {
    const ranges = this.targetRanges
    for (const range of ranges) {
      const nodes = isolateTextNodes(edit, range)
      changeInlineFormat(edit, nodes, change)
      const first = nodes[0]
      const last = nodes.at(-1)
      if (this.cells.length === 0 && first && last) {
        edit.selection = {
          anchor: { node: first, offset: 0 },
          focus: { node: last, offset: last.length },
        }
      }
    }
  }

  /** Löscht jede Formatierung der Markierung, ohne Markierung die des Absatzes am Cursor. */
  clearAllFormatting(source: string): void {
    const atCaret = this.cells.length === 0 && this.isCollapsed
    const ranges = atCaret ? this.blocks.map(rangeOfOwnContents) : this.targetRanges
    this.pending = null
    this.run(source, (edit) => {
      const texts = ranges.flatMap((range) => clearFormatting(edit, range))
      const first = texts[0]
      const last = texts.at(-1)
      if (atCaret || this.cells.length > 0 || !first || !last) return
      edit.selection = {
        anchor: { node: first, offset: 0 },
        focus: { node: last, offset: last.length },
      }
    })
  }

  // ---- Absätze ----

  /** Absätze der Markierung, ohne etwas zu verändern. */
  get blocks(): Element[] {
    return this.targetRanges.flatMap((range) => blocksInRange(this.root, range))
  }

  changeBlocks(source: string, change: (edit: Edit, blocks: Element[]) => void): void {
    this.run(source, (edit) => change(edit, this.blocksIn(edit)))
  }

  /** Absätze der Markierung innerhalb einer laufenden Änderung; loser Text wird zu Absätzen. */
  blocksIn(edit: Edit): Element[] {
    if (this.cells.length > 0) return this.cells.flatMap(blocksOfCell)
    const selection = edit.selection ?? this.selection
    return selection ? paragraphsInRange(edit, toRange(selection)) : []
  }

  /** Nächstes umgebendes Element, auf das der Selektor passt (innerhalb des eigenen Texts). */
  closest<T extends Element>(selector: string): T | null {
    const node = this.cells[0] ?? this.selection?.anchor.node
    const element = node instanceof Element ? node : node?.parentElement
    const match = element?.closest<T>(selector) ?? null
    return match && !match.contains(this.root) && this.root.contains(match) ? match : null
  }

  // ---- Listen ----

  get selectedItems(): HTMLLIElement[] {
    const items = this.blocks.map((block) => itemOf(block, this.root))
    return [...new Set(items.filter((item) => item !== null))]
  }

  /** Ein- oder Ausrücken mit Tab; false, wenn der Cursor in keiner Liste steht. */
  shiftListLevel(direction: 'in' | 'out'): boolean {
    const items = this.selectedItems
    if (items.length === 0) return false
    this.run('listLevel', (edit) => {
      if (direction === 'in') indentItems(edit, items)
      else outdentItems(edit, items)
    })
    return true
  }

  // ---- Eingaben ----

  private handleInput(event: InputEvent, range: PointRange): boolean {
    this.endPreview()
    const { inputType } = event
    if (inputType.startsWith('insertFrom') && event.dataTransfer) {
      this.paste(event.dataTransfer, range)
      return true
    }
    const [cell] = this.cells
    if (cell && inputType.startsWith('delete')) {
      const { cells } = this
      this.run('table.clear', (edit) => clearCells(edit, cells))
      return true
    }
    if (cell && inputType === 'insertText') {
      // Wie in Excel: Tippen ersetzt den Inhalt der aktiven Zelle
      const text = event.data ?? ''
      this.run('insertText', (edit) => {
        setCellText(edit, cell, text)
        const last = cell.lastChild as Node
        edit.setCaret(isText(last) ? { node: last, offset: last.length } : firstCaretPoint(cell))
      })
      this.setCells([])
      return true
    }
    if (inputType === 'insertParagraph') return this.handleEnter(range)
    if (inputType === 'deleteContentBackward' && this.isCollapsed) {
      return this.handleBackspaceAtStart()
    }
    return false
  }

  /** Nach einem getippten Zeichen; ein eigener Schritt, damit Rückgängig das Getippte zurückgibt. */
  private autoFormat(typed: string): void {
    if (this.options.autoFormat?.() === false || !this.isCollapsed) return
    const caret = this.selection?.focus
    const format = caret && autoFormatAt(this.root, caret, typed)
    if (format) this.run('autoFormat', (edit) => applyAutoFormat(edit, format))
  }

  private handleEnter(range: PointRange): boolean {
    const item = itemOf(range.start.node, this.root)
    if (item) {
      this.run('insertParagraph', (edit) => {
        if (!isSamePoint(range.start, range.end)) deleteRange(edit, range)
        else if (isBlankItem(item)) {
          leaveList(edit, item)
          return
        }
        insertParagraph(edit)
        startCheckItem(edit)
      })
      return true
    }
    return false
  }

  /** Backspace am Anfang eines Listenpunkts nimmt ihn aus der Liste. */
  private handleBackspaceAtStart(): boolean {
    const anchor = this.selection?.anchor
    if (!anchor) return false
    const item = itemOf(anchor.node, this.root)
    if (!item) return false
    const before = new Range()
    before.setStart(item, 0)
    before.setEnd(anchor.node, anchor.offset)
    const text = before.toString()
    const isCheck = /^[☐☑][\u00a0 ]?$/.test(text)
    if ((text.trim() !== '' && !isCheck) || before.cloneContents().querySelector('img, br')) {
      return false
    }
    this.run('leaveList', (edit) => leaveList(edit, item))
    return true
  }

  /**
   * Fügt die Zwischenablage auf eine bestimmte Art ein. Ohne Leserecht gilt die Art für das
   * nächste Ctrl+V; dann liefert die Funktion false.
   */
  pasteFromClipboard(mode: PasteMode): boolean {
    this.endPreview()
    this.focus()
    this.pasteMode = mode
    document.execCommand('paste')
    return this.pasteMode === null
  }

  /**
   * Fremdes HTML als eigene Zeilen an die Schreibmarke, bereinigt wie beim Einfügen aus der
   * Zwischenablage; ohne Schreibmarke an den Anfang. false, wenn nach dem Bereinigen nichts bleibt.
   */
  insertHtml(html: string, keepLook = false): boolean {
    const fragment = cleanClipboardHtml(html, keepLook)
    if (!fragment.hasChildNodes()) return false
    this.endPreview()
    this.focus()
    this.run('insertFromPaste', (edit) => {
      if (!edit.selection) edit.setCaret(firstCaretPoint(edit.root))
      if (!edit.selection) return
      const range = toRange(edit.selection)
      if (!isSamePoint(range.start, range.end)) deleteRange(edit, range)
      // Der erste Absatz soll nicht am Text kleben, der schon da steht
      const block = closestBlock(edit.selection.anchor.node, edit.root)
      if (block instanceof HTMLParagraphElement && !isBlank(block)) insertParagraph(edit)
      insertFragment(edit, fragment)
    })
    return true
  }

  paste(data: DataTransfer, range: PointRange | null = this.range): void {
    const mode = this.pasteMode
    this.pasteMode = null
    if (mode === 'plain' || mode === 'table') {
      this.pasteText(data, mode)
      return
    }
    const files = [...data.files].filter(
      ({ type }) => this.options.acceptsAllFiles || type.startsWith('image/'),
    )
    const plainHtml = data.getData('text/html')
    // Nicht jede Zwischenablage reicht das eigene Format durch: sonst am Inhalt erkennen
    const isOwnHtml = lastCopied !== '' && plainHtml.includes(lastCopied)
    const own = data.getData(OWN_CLIPBOARD_TYPE) || (isOwnHtml ? lastCopied : '')
    const html = own || plainHtml
    const text = data.getData('text/plain')
    if (files.length > 0 && !own && !hasText(html)) {
      this.options.onFiles?.(files)
      return
    }
    const keepLook = mode === 'source'
    const fragment = own ? parseFragment(own) : html ? cleanClipboardHtml(html, keepLook) : null
    const table = fragment && onlyTable(fragment)
    if (table && this.options.onPasteTable?.(this, table, own !== '' || keepLook)) return
    if (!fragment && this.options.onPasteTable) {
      const rows = parseTabularText(text)
      if (rows && this.options.onPasteTable(this, rows, false)) return
    }
    this.run('insertFromPaste', (edit) => {
      if (range) edit.selection = { anchor: range.start, focus: range.end }
      const target = range?.start.node ?? this.root
      const block = closestBlock(target, this.root)
      if (fragment?.hasChildNodes() && !(block instanceof HTMLPreElement)) {
        insertFragment(edit, fragment)
        return
      }
      if (range && !isSamePoint(range.start, range.end)) deleteRange(edit, range)
      insertPlainText(edit, text)
    })
  }

  /** Nur Text; als Tabelle oder in einer Tabelle verteilt er sich auf die Zellen. */
  private pasteText(data: DataTransfer, mode: 'plain' | 'table'): void {
    const text = data.getData('text/plain')
    const inTable = this.closest('td, th') !== null
    const rows = mode === 'table' || inTable ? parseTabularText(text) : null
    const html = mode === 'table' ? cleanClipboardHtml(data.getData('text/html')) : null
    const table = html?.querySelector('table')
    if (table && this.options.onPasteTable?.(this, table, false)) return
    // Ohne erkennbare Spalten: jede Zeile eine Zelle
    const lines = text.trimEnd().split(/\r?\n/)
    const content = rows ?? (mode === 'table' && lines.length > 1 ? lines.map((l) => [l]) : null)
    if (content && this.options.onPasteTable?.(this, content, false)) return
    this.pastePlainText(text)
  }

  pastePlainText(text: string): void {
    this.run('insertFromPaste', (edit) => {
      if (edit.selection && !this.isCollapsed) deleteRange(edit, toRange(edit.selection))
      insertPlainText(edit, text)
    })
  }

  /** HTML der Markierung samt umgebender Formate. */
  selectedHtml(): string {
    const { range } = this
    if (!range) return ''
    const dom = new Range()
    dom.setStart(range.start.node, range.start.offset)
    dom.setEnd(range.end.node, range.end.offset)
    let content: Node = dom.cloneContents()
    for (
      let parent: Node = isText(dom.commonAncestorContainer)
        ? parentOf(dom.commonAncestorContainer)
        : dom.commonAncestorContainer;
      parent !== this.root;
      parent = parentOf(parent)
    ) {
      if (/^(TD|TH|DIV)$/.test(parent.nodeName)) break
      const shell = parent.cloneNode(false)
      shell.appendChild(content)
      content = shell
    }
    const holder = document.createElement('div')
    holder.append(content)
    return holder.innerHTML
  }

  private copy(event: ClipboardEvent): void {
    if (!event.clipboardData) return
    const context = this.cells.length > 0 ? cellContext(this) : null
    if (context) {
      const { html, text } = copySelection(context)
      this.writeClipboard(event.clipboardData, html, text)
      event.preventDefault()
      return
    }
    if (this.isCollapsed) return
    this.writeClipboard(event.clipboardData, this.selectedHtml(), String(getSelection() ?? ''))
    event.preventDefault()
  }

  writeClipboard(data: DataTransfer, html: string, text: string): void {
    lastCopied = html
    data.setData(OWN_CLIPBOARD_TYPE, html)
    data.setData('text/html', html)
    data.setData('text/plain', text)
  }

  private cut(event: ClipboardEvent): void {
    this.copy(event)
    const context = this.cells.length > 0 ? cellContext(this) : null
    if (context) {
      cutSelection(this, context)
      return
    }
    const { range } = this
    if (!event.defaultPrevented || !range) return
    this.run('deleteByCut', (edit) => deleteRange(edit, range))
  }
}

/** Führt nach, was vom geänderten Inhalt abhängt: Ergebniszellen und Farben in Code-Blöcken. */
function updateDependents(edit: Edit, source: string): void {
  const changed = new Set<Element>()
  for (const operation of edit.operations) {
    if (operation.type === 'setAttribute') continue
    const node = operation.type === 'replaceText' ? operation.node : operation.parent
    const element = node instanceof Element ? node : node.parentElement
    if (element && edit.root.contains(element)) changed.add(element)
  }
  // Von Hand überschriebene Ergebnisse rechnen nicht mehr mit
  if (/^(insert|delete|native)/.test(source)) {
    for (const element of changed) {
      const cell = element.closest('[data-calc]')
      if (cell) edit.setAttribute(cell, 'data-calc', null)
    }
  }
  for (const cell of edit.root.querySelectorAll('[data-calc]')) {
    const table = cell.closest('table')
    if (table) recalculate(edit, table)
  }
  const blocks = new Set([...changed].map((element) => element.closest('table.block-code')))
  for (const block of blocks) if (block) highlightCode(edit, block)
}

/** Absätze in der Zelle oder, bei reinem Text, die Zelle selbst. */
function blocksOfCell(cell: HTMLTableCellElement): Element[] {
  const blocks = blocksInRange(cell, rangeOfContents(cell))
  return blocks.length > 0 ? blocks : [cell]
}

const hasText = (html: string) =>
  html !== '' && (parseFragment(html).textContent ?? '').trim() !== ''

export function parseFragment(html: string): DocumentFragment {
  const template = document.createElement('template')
  template.innerHTML = html
  // Auch das «eigene» Format kann von einer fremden Seite stammen: nichts Ausführbares
  for (const element of template.content.querySelectorAll('*')) {
    if (/^(SCRIPT|IFRAME|OBJECT|EMBED|FORM|META|LINK|STYLE)$/.test(element.tagName)) {
      element.remove()
      continue
    }
    for (const { name } of [...element.attributes]) {
      if (name.startsWith('on')) element.removeAttribute(name)
    }
  }
  return document.importNode(template.content, true)
}

/** Besteht der Inhalt nur aus einer Tabelle? */
function onlyTable(fragment: DocumentFragment): HTMLTableElement | null {
  const nodes = [...fragment.childNodes].filter(
    (node) => !(isText(node) && !node.data.trim()) && !(node instanceof HTMLBRElement),
  )
  const [table] = nodes
  return nodes.length === 1 && table instanceof HTMLTableElement ? table : null
}

/** Text mit Tabulatoren (Excel) oder CSV mit Strichpunkt; sonst null. */
export function parseTabularText(text: string): string[][] | null {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n')
  for (const separator of ['\t', ';']) {
    // Strichpunkte kommen auch in Sätzen vor; in CSV folgt darauf kein Leerzeichen
    if (separator === ';' && (lines.length < 2 || text.includes('; '))) continue
    const rows = lines.map((line) => splitLine(line, separator))
    const width = rows[0]?.length ?? 0
    if (width > 1 && rows.every((row) => row.length === width)) return rows
  }
  return null
}

function splitLine(line: string, separator: string): string[] {
  const cells: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const char = line[i]
    if (quoted) {
      if (char !== '"') cell += char
      else if (line[i + 1] === '"') {
        cell += '"'
        i++
      } else quoted = false
    } else if (char === '"' && cell === '') quoted = true
    else if (char === separator) {
      cells.push(cell)
      cell = ''
    } else cell += char
  }
  return [...cells, cell]
}
