import { ensurePlaceholder } from '../editing/delete-range'
import type { Edit } from '../editing/edit'
import { calculateValue, sortOrder } from './calculate'
import { fillSeries } from './fill-series'
import { type CellRange, cellText, hasHeaderRow, TableGrid } from './grid'
import { applyLayout, type TableLayout } from './layouts'
import { completeGrid, insertColumns, insertRows, mobileWrapperOf, reorderRows } from './structure'
import {
  detectColumnType,
  formatDate,
  formatNumber,
  type NumberStyle,
  parseDate,
  parseNumber,
  writeNumber,
} from './values'

type Cell = HTMLTableCellElement

/** Neue leere Tabelle; die Breiten verteilen sich auf eine normale Mailbreite. */
export function createTable(
  doc: Document,
  rows: number,
  cols: number,
  header: boolean,
): HTMLTableElement {
  const table = doc.createElement('table')
  const width = Math.max(60, Math.min(150, Math.floor(600 / cols) - 20))
  for (let row = 0; row < rows; row++) {
    const tr = table.insertRow()
    for (let col = 0; col < cols; col++) {
      const cell = doc.createElement(header && row === 0 ? 'th' : 'td')
      cell.style.width = `${width}px`
      cell.append(doc.createElement('br'))
      tr.append(cell)
    }
  }
  return table
}

/** Ersetzt den Inhalt einer Zelle durch Text; das Zeichenformat des bisherigen Texts bleibt. */
export function setCellText(edit: Edit, cell: Cell, text: string): void {
  const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT)
  let first: Text | null = null
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    if (node.data.trim()) {
      first = node
      break
    }
  }
  const lines = text.split('\n')
  if (first && text !== '' && lines.length === 1) {
    for (let keep: Node = first; keep !== cell; keep = keep.parentNode as Node) {
      for (const sibling of [...(keep.parentNode as Node).childNodes]) {
        if (sibling !== keep) edit.removeNode(sibling)
      }
    }
    edit.replaceText(first, 0, first.length, text)
    return
  }
  for (const node of [...cell.childNodes]) edit.removeNode(node)
  lines.forEach((line, index) => {
    if (index > 0) edit.insertNode(document.createElement('br'), cell, null)
    if (line) edit.insertNode(document.createTextNode(line), cell, null)
  })
  ensurePlaceholder(edit, cell)
}

export function clearCells(edit: Edit, cells: readonly Cell[]): void {
  for (const cell of cells) setCellText(edit, cell, '')
}

/** Ist die erste Zeile vermutlich eine Kopfzeile (Text über Zahlen, alles ausgefüllt)? */
export function looksLikeHeader(rows: readonly (readonly string[])[]): boolean {
  const [first, ...others] = rows
  if (!first || others.length === 0) return false
  const isLabel = (text: string) => text.trim() !== '' && !parseNumber(text) && !parseDate(text)
  return first.every(isLabel) && new Set(first).size === first.length
}

/** Baut aus Textwerten (Excel, CSV) eine Tabelle; Kopfzeile wird erkannt. */
export function tableFromRows(
  doc: Document,
  rows: readonly (readonly string[])[],
): HTMLTableElement {
  const table = doc.createElement('table')
  const header = looksLikeHeader(rows)
  rows.forEach((values, index) => {
    const tr = table.insertRow()
    for (const value of values) {
      const cell = doc.createElement(header && index === 0 ? 'th' : 'td')
      value
        .trim()
        .split('\n')
        .forEach((line, i) => {
          if (i > 0) cell.append(doc.createElement('br'))
          cell.append(line)
        })
      if (!value.trim()) cell.replaceChildren(doc.createElement('br'))
      tr.append(cell)
    }
  })
  return table
}

/** Zeilen, die Daten enthalten: ohne Kopfzeile und ohne Ergebniszeilen am Schluss. */
export function dataRows(table: HTMLTableElement): { first: number; last: number } {
  const first = hasHeaderRow(table) ? 1 : 0
  let last = table.rows.length - 1
  while (last >= first && isResultRow(table.rows[last])) last--
  return { first, last }
}

export const CALCULATION_LABELS = {
  sum: 'Summe',
  average: 'Mittelwert',
  count: 'Anzahl',
  median: 'Median',
  min: 'Minimum',
  max: 'Maximum',
} as const

const RESULT_LABEL = /^(summe|total|mittelwert|durchschnitt|anzahl|median|minimum|maximum|ø)\b/i

function isResultRow(row: HTMLTableRowElement | undefined): boolean {
  if (!row) return false
  return (
    row.querySelector(':scope > [data-calc]') !== null ||
    [...row.cells].some((cell) => RESULT_LABEL.test(cellText(cell)))
  )
}

const columnValues = (grid: TableGrid, col: number, first: number, last: number): string[] =>
  Array.from({ length: last - first + 1 }, (_, i) => {
    const info = grid.at(first + i, col)
    return info && info.row === first + i ? cellText(info.cell) : ''
  })

/** Sortiert nach einer Spalte; Kopf- und Ergebniszeile bleiben stehen. Null = nicht möglich. */
export function sortTable(
  edit: Edit,
  table: HTMLTableElement,
  col: number,
  descending: boolean,
): boolean {
  const grid = completeGrid(edit, table)
  const { first, last } = dataRows(table)
  // Über Zeilen verbundene Zellen lassen sich nicht umsortieren
  if (grid.cells.some((info) => info.rowSpan > 1 && info.row + info.rowSpan > first)) return false
  reorderRows(edit, table, first, sortOrder(columnValues(grid, col, first, last), descending))
  return true
}

/** Ist die Spalte schon aufsteigend sortiert? Dann sortiert der nächste Klick absteigend. */
export function isSortedAscending(table: HTMLTableElement, col: number): boolean {
  const grid = new TableGrid(table)
  const { first, last } = dataRows(table)
  return sortOrder(columnValues(grid, col, first, last), false).every((value, i) => value === i)
}

/**
 * Schreibt ein Ergebnis unter die Spalte. Solange der Editor offen ist, rechnet es mit
 * (`data-calc`); beim Übernehmen bleibt nur der feste Wert.
 */
export function addCalculation(
  edit: Edit,
  table: HTMLTableElement,
  columns: readonly number[],
  kind: keyof typeof CALCULATION_LABELS,
): void {
  const last = table.rows.length - 1
  if (!isResultRow(table.rows[last])) {
    insertRows(edit, table, last + 1, 1, last)
    for (const cell of table.rows[last + 1]?.cells ?? []) {
      edit.setStyle(cell, 'border-top', '2px solid #57606a')
      edit.setStyle(cell, 'font-weight', 'bold')
    }
  }
  const grid = completeGrid(edit, table)
  const row = grid.height - 1
  for (const col of columns) {
    const info = grid.at(row, col)
    if (!info) continue
    markAsResult(edit, info.cell, kind)
  }
  const label = grid.at(row, 0)
  if (label && !columns.includes(0)) {
    const kinds = new Set(
      [...(grid.rows[row]?.cells ?? [])].map((cell) => cell.getAttribute('data-calc')),
    )
    kinds.delete(null)
    const names = [...kinds].map(
      (name) => CALCULATION_LABELS[name as keyof typeof CALCULATION_LABELS],
    )
    const current = cellText(label.cell)
    if (!current || RESULT_LABEL.test(current)) setCellText(edit, label.cell, names.join(' / '))
  }
  recalculate(edit, table)
}

function markAsResult(edit: Edit, cell: Cell, kind: keyof typeof CALCULATION_LABELS): void {
  edit.setAttribute(cell, 'data-calc', kind)
  edit.setAttribute(cell, FORMAT_ATTRIBUTE, null)
  edit.setStyle(cell, 'text-align', 'right')
}

/** Zeilen über `row`, mit denen ein Ergebnis rechnet: alle Daten, aber keine anderen Ergebnisse. */
function valuesAbove(grid: TableGrid, row: number, col: number, first: number): string[] {
  return columnValues(grid, col, first, row - 1).filter(
    (_, i) => !grid.at(first + i, col)?.cell.hasAttribute('data-calc'),
  )
}

/**
 * Schreibt das Ergebnis über die darüberliegenden Zellen direkt in die Zeile `row`.
 * Liefert, in wie vielen Spalten es etwas zu rechnen gab.
 */
export function calculateInRow(
  edit: Edit,
  table: HTMLTableElement,
  row: number,
  columns: readonly number[],
  kind: keyof typeof CALCULATION_LABELS,
): number {
  const grid = completeGrid(edit, table)
  const { first } = dataRows(table)
  const targets = columns.flatMap((col) => {
    const info = grid.at(row, col)
    const values = valuesAbove(grid, row, col, first)
    const isUseful = kind === 'count' ? values.some(Boolean) : values.some(parseNumber)
    return info && isUseful ? [info.cell] : []
  })
  for (const cell of targets) markAsResult(edit, cell, kind)
  recalculate(edit, table)
  return targets.length
}

/** Gewähltes Zahlenformat einer Ergebniszelle, damit es beim Neurechnen bleibt */
export const FORMAT_ATTRIBUTE = 'data-format'

export function readFormat(cell: Element): NumberStyle | null {
  try {
    const stored = JSON.parse(cell.getAttribute(FORMAT_ATTRIBUTE) ?? 'null') as NumberStyle | null
    return Number.isInteger(stored?.decimals) ? stored : null
  } catch {
    // Von Hand in der HTML-Ansicht verändert
    return null
  }
}

/** Rechnet die Ergebniszellen neu. */
export function recalculate(edit: Edit, table: HTMLTableElement): void {
  if (!table.querySelector('[data-calc]')) return
  const grid = new TableGrid(table)
  const { first } = dataRows(table)
  for (const { cell, row, col } of grid.cells) {
    const kind = cell.getAttribute('data-calc') as keyof typeof CALCULATION_LABELS | null
    if (!kind) continue
    const result = calculateValue(kind, valuesAbove(grid, row, col, first))
    const format = readFormat(cell)
    const text = !result
      ? ''
      : format
        ? writeNumber(result.value, format)
        : formatNumber(result.value, result.like)
    if (cellText(cell) !== text.replaceAll('\u00a0', ' ')) setCellText(edit, cell, text)
  }
}

/** Spalten mit Zahlen, in denen ein Ergebnis Sinn ergibt. */
export function numericColumns(table: HTMLTableElement): number[] {
  const grid = new TableGrid(table)
  const { first, last } = dataRows(table)
  if (last < first) return []
  return Array.from({ length: grid.width }, (_, col) => col).filter(
    (col) => detectColumnType(columnValues(grid, col, first, last)) === 'number',
  )
}

/** Richtet Spalten nach ihrem Inhalt aus: Zahlen rechts, Datum einheitlich dd.mm.yyyy. */
export function alignByType(edit: Edit, table: HTMLTableElement): void {
  const grid = new TableGrid(table)
  const { first, last } = dataRows(table)
  for (let col = 0; col < grid.width; col++) {
    const type = detectColumnType(columnValues(grid, col, first, last))
    if (type === 'text') continue
    for (const info of grid.cellsIn(grid.columnRange(col))) {
      if (info.colSpan > 1) continue
      if (type === 'number') edit.setStyle(info.cell, 'text-align', 'right')
      const date = type === 'date' && info.row >= first ? parseDate(cellText(info.cell)) : null
      if (date && cellText(info.cell) !== formatDate(date)) {
        setCellText(edit, info.cell, formatDate(date))
      }
    }
  }
}

/**
 * Setzt das Muster aus `source` in `target` fort. `target` schliesst direkt an eine Seite
 * von `source` an (unten, oben, rechts oder links).
 */
export function fillRange(
  edit: Edit,
  table: HTMLTableElement,
  source: CellRange,
  target: CellRange,
): void {
  const grid = new TableGrid(table)
  const vertical = target.top > source.bottom || target.bottom < source.top
  const backward = target.bottom < source.top || target.right < source.left
  const [from, to] = vertical ? [source.left, source.right] : [source.top, source.bottom]
  for (let line = from; line <= to; line++) {
    const cellsOf = (range: CellRange) => {
      const [start, end] = vertical ? [range.top, range.bottom] : [range.left, range.right]
      return Array.from({ length: end - start + 1 }, (_, i) =>
        vertical ? grid.at(start + i, line) : grid.at(line, start + i),
      ).filter((info) => info !== null)
    }
    const sources = cellsOf(source)
    const targets = cellsOf(target)
    if (backward) targets.reverse()
    const values = fillSeries(
      sources.map(({ cell }) => cellText(cell)),
      targets.length,
      backward,
    )
    targets.forEach(({ cell }, index) => {
      const like = sources[index % sources.length]?.cell
      setCellText(edit, cell, values[index] ?? '')
      if (like && like.style.textAlign !== cell.style.textAlign) {
        edit.setStyle(cell, 'text-align', like.style.textAlign || null)
      }
    })
  }
}

export type CopyKind = 'cells' | 'rows' | 'columns'

/** Marke an kopierten Zellen: was markiert war, bestimmt, wie eingefügt wird. */
export const COPY_KIND = 'data-copy'

/** Kopie der Zellen als eigene Tabelle samt Gestaltung. */
export function copyCells(
  table: HTMLTableElement,
  range: CellRange,
  kind: CopyKind,
): HTMLTableElement {
  const grid = new TableGrid(table)
  const copy = table.cloneNode(false) as HTMLTableElement
  copy.setAttribute(COPY_KIND, kind)
  for (let row = range.top; row <= range.bottom; row++) {
    const tr = copy.insertRow()
    const own = grid.cellsIn({ ...range, top: row, bottom: row }).filter((info) => info.row === row)
    for (const { cell } of own) {
      const clone = cell.cloneNode(true) as Cell
      clone.removeAttribute('data-calc')
      tr.append(clone)
    }
  }
  return copy
}

/**
 * Fügt kopierte Zellen ab (row, col) ein. Ganze Zeilen/Spalten kommen als neue dazwischen,
 * Bereiche überschreiben den Inhalt; fehlende Zeilen und Spalten kommen hinzu.
 * Liefert den belegten Bereich.
 */
export function pasteCells(
  edit: Edit,
  table: HTMLTableElement,
  content: HTMLTableElement,
  row: number,
  col: number,
): CellRange {
  const kind = content.getAttribute(COPY_KIND) as CopyKind | null
  const source = new TableGrid(content)
  let start = { row, col }
  if (kind === 'rows') {
    const header = hasHeaderRow(table) && row === 0
    start = { row: row + 1, col: 0 }
    insertRows(edit, table, start.row, source.height, header ? 1 : row)
  } else if (kind === 'columns') {
    start = { row: 0, col: col + 1 }
    insertColumns(edit, table, start.col, source.width, col)
  }
  let grid = completeGrid(edit, table)
  const missingRows = start.row + source.height - grid.height
  if (missingRows > 0) insertRows(edit, table, grid.height, missingRows)
  const missingCols = start.col + source.width - grid.width
  if (missingCols > 0) insertColumns(edit, table, grid.width, missingCols)
  grid = new TableGrid(table)

  for (const info of source.cells) {
    const target = grid.at(start.row + info.row, start.col + info.col)
    if (!target) continue
    if (kind === null || kind === 'cells') {
      // Fremder Inhalt übernimmt das Aussehen der Tabelle
      replaceContents(edit, target.cell, info.cell)
      const background = info.cell.style.backgroundColor
      if (kind && background) edit.setStyle(target.cell, 'background-color', background)
    } else {
      replaceContents(edit, target.cell, info.cell)
      const style = info.cell.getAttribute('style')
      if (style && info.cell.tagName === target.cell.tagName) {
        edit.setAttribute(target.cell, 'style', style)
      }
    }
  }
  return {
    top: start.row,
    left: start.col,
    bottom: start.row + source.height - 1,
    right: start.col + source.width - 1,
  }
}

function replaceContents(edit: Edit, target: Cell, source: Cell): void {
  if (target.contains(source)) return
  for (const node of [...target.childNodes]) edit.removeNode(node)
  for (const node of source.childNodes) {
    edit.insertNode(edit.root.ownerDocument.importNode(node, true), target, null)
  }
  ensurePlaceholder(edit, target)
}

export interface Condition {
  kind: 'contains' | 'equals' | 'greater' | 'less' | 'negative' | 'empty' | 'duplicate'
  value: string
}

/** Zellen, auf die eine Regel der bedingten Formatierung zutrifft. */
export function matchingCells(cells: readonly Cell[], { kind, value }: Condition): Cell[] {
  const texts = cells.map((cell) => cellText(cell))
  const needle = value.trim().toLowerCase()
  const limit = parseNumber(value)?.value ?? null
  const matches = (text: string): boolean => {
    const number = parseNumber(text)?.value ?? null
    switch (kind) {
      case 'contains':
        return needle !== '' && text.toLowerCase().includes(needle)
      case 'equals':
        return needle !== '' && text.toLowerCase() === needle
      case 'greater':
        return number !== null && limit !== null && number > limit
      case 'less':
        return number !== null && limit !== null && number < limit
      case 'negative':
        return number !== null && number < 0
      case 'empty':
        return text === ''
      case 'duplicate':
        return text !== '' && texts.filter((other) => other === text).length > 1
    }
  }
  return cells.filter((_, index) => matches(texts[index] ?? ''))
}

/** Was an einer Tabelle verbaut ist; leer = in Ordnung. */
export function tableProblems(table: HTMLTableElement): string[] {
  const grid = new TableGrid(table)
  const problems: string[] = []
  const full = Array.from({ length: grid.height }, (_, row) =>
    Array.from({ length: grid.width }, (_, col) => grid.at(row, col) !== null).every(Boolean),
  )
  if (!full.every(Boolean)) problems.push('Zeilen sind unterschiedlich lang')
  if (table.querySelector('table')) problems.push('Tabelle in der Tabelle')
  if (grid.rows.some((row) => row.cells.length === 0)) problems.push('Leere Zeilen im HTML')
  if (table.style.borderCollapse !== 'collapse') problems.push('Doppelte Rahmenlinien möglich')
  return problems
}

/**
 * Bringt eine verbaute Tabelle in eine saubere Form: überall gleich viele Zellen, keine
 * verschachtelten Tabellen, keine veralteten Attribute, einheitliche Gestaltung.
 */
export function repairTable(edit: Edit, table: HTMLTableElement, layout: TableLayout | null): void {
  for (const inner of [...table.querySelectorAll('table')].reverse()) flattenNested(edit, inner)
  for (const row of [...table.rows]) if (row.cells.length === 0) edit.removeNode(row)
  for (const { cell, rowSpan, colSpan } of new TableGrid(table).cells) {
    // Zu gross angegebene Verbindungen laufen sonst über den Rand hinaus
    if (cell.rowSpan !== rowSpan) {
      edit.setAttribute(cell, 'rowspan', rowSpan > 1 ? String(rowSpan) : null)
    }
    if (colSpan === 1 && cell.hasAttribute('colspan')) edit.setAttribute(cell, 'colspan', null)
    const align = cell.getAttribute('align')
    if (align) {
      edit.setAttribute(cell, 'align', null)
      if (!cell.style.textAlign) edit.setStyle(cell, 'text-align', align)
    }
    for (const name of ['nowrap', 'class', 'id', 'height']) {
      if (cell.hasAttribute(name)) edit.setAttribute(cell, name, null)
    }
  }
  completeGrid(edit, table)
  for (const { cell } of new TableGrid(table).cells) ensurePlaceholder(edit, cell)
  if (layout) applyLayout(edit, table, layout)
  else edit.setStyle(table, 'border-collapse', 'collapse')
}

/** Verschachtelte Tabelle → Zeilen mit Zeilenumbruch, Zellen mit Leerzeichen getrennt. */
function flattenNested(edit: Edit, inner: HTMLTableElement): void {
  const parent = inner.parentNode as Node
  ;[...inner.rows].forEach((row, index) => {
    if (index > 0) edit.insertNode(document.createElement('br'), parent, inner)
    ;[...row.cells].forEach((cell, i) => {
      if (i > 0) edit.insertNode(document.createTextNode(' '), parent, inner)
      edit.moveChildren(cell, parent, inner)
    })
  })
  edit.removeNode(inner)
}

/** Breite Tabelle auf schmalen Bildschirmen seitlich scrollen statt die Mail zu verbreitern. */
export function toggleMobileScroll(edit: Edit, table: HTMLTableElement): void {
  const wrapper = mobileWrapperOf(table)
  if (wrapper) {
    edit.unwrapElement(wrapper)
    return
  }
  const next = document.createElement('div')
  next.setAttribute('style', 'overflow-x: auto; max-width: 100%;')
  edit.wrapNodes([table], next)
}
