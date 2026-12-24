import { firstCaretPoint } from '../editing/delete-range'
import type { Editor } from '../editor'
import { insertBlock } from '../format/blocks'
import {
  alignByType,
  type CopyKind,
  clearCells,
  copyCells,
  pasteCells,
  tableFromRows,
} from './content'
import { type CellRange, cellText, DATA_TABLE, type GridCell, TableGrid } from './grid'
import { applyLayout, type TableLayout } from './layouts'
import { caretInCell, deleteColumns, deleteRows, insertRows } from './structure'

type Cell = HTMLTableCellElement

/** Alles, was Tabellenbefehle über die aktuelle Stelle wissen müssen. */
export interface CellContext {
  table: HTMLTableElement
  grid: TableGrid
  /** Zelle mit dem Cursor bzw. erste markierte Zelle */
  active: GridCell
  /** Markierte Zellen oder nur die aktive */
  cells: Cell[]
  range: CellRange
}

export function cellContext(editor: Editor): CellContext | null {
  const cell = editor.cells[0] ?? editor.closest<Cell>('td, th')
  const table = cell?.closest('table')
  if (!cell || !table?.matches(DATA_TABLE)) return null
  const grid = new TableGrid(table)
  const active = grid.find(cell)
  const cells = editor.cells.length > 0 ? [...editor.cells] : [cell]
  const range = grid.rangeOf(cells)
  return active && range ? { table, grid, active, cells, range } : null
}

/** Markiert das Rechteck zwischen zwei Zellen. */
export function selectRange(editor: Editor, grid: TableGrid, range: CellRange): void {
  editor.setCells(grid.cellsIn(range).map(({ cell }) => cell))
}

export function selectBetween(editor: Editor, anchor: Cell, focus: Cell): void {
  const table = anchor.closest('table')
  if (!table || focus.closest('table') !== table) return
  const grid = new TableGrid(table)
  const range = grid.rangeOf([anchor, focus])
  if (range) selectRange(editor, grid, range)
}

/** Sind ganze Zeilen oder Spalten markiert (aber nicht die ganze Tabelle)? */
export function copyKindOf({ grid, range }: CellContext): CopyKind {
  const allColumns = range.left === 0 && range.right === grid.width - 1
  const allRows = range.top === 0 && range.bottom === grid.height - 1
  if (allColumns && !allRows) return 'rows'
  if (allRows && !allColumns) return 'columns'
  return 'cells'
}

/** Markierte Zellen für die Zwischenablage: HTML für Mail und Word, Text für Excel. */
export function copySelection(context: CellContext): { html: string; text: string } {
  const { table, grid, range } = context
  const copy = copyCells(table, range, copyKindOf(context))
  const quote = (text: string) => (/[\t\n"]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text)
  const rows = Array.from({ length: range.bottom - range.top + 1 }, (_, r) =>
    Array.from({ length: range.right - range.left + 1 }, (_, c) => {
      const info = grid.at(range.top + r, range.left + c)
      const isFirst = info?.row === range.top + r && info.col === range.left + c
      return isFirst ? quote(cellText(info.cell)) : ''
    }).join('\t'),
  )
  return { html: copy.outerHTML, text: rows.join('\n') }
}

/** Nach dem Kopieren beim Ausschneiden: ganze Zeilen/Spalten verschwinden, sonst nur der Inhalt. */
export function cutSelection(editor: Editor, context: CellContext): void {
  const kind = copyKindOf(context)
  const { table, range, cells } = context
  editor.run('table.cut', (edit) => {
    if (kind === 'rows') deleteRows(edit, table, range.top, range.bottom)
    else if (kind === 'columns') deleteColumns(edit, table, range.left, range.right)
    else clearCells(edit, cells)
    if (kind !== 'cells') caretInCell(edit, table, range.top, range.left)
  })
}

/** Fügt Tabelleninhalt ein: in eine Tabelle hinein nahtlos, sonst als neue Tabelle. */
export function pasteTable(
  editor: Editor,
  content: HTMLTableElement | string[][],
  own: boolean,
  layout: TableLayout,
): void {
  const source = Array.isArray(content) ? tableFromRows(document, content) : content
  const context = cellContext(editor)
  if (context) {
    const { table, active } = context
    editor.run('table.paste', (edit) => {
      const range = pasteCells(edit, table, source, active.row, active.col)
      caretInCell(edit, table, range.top, range.left)
    })
    const pasted = cellContext(editor)
    if (pasted && source.querySelectorAll('td, th').length > 1) {
      const { row, col } = pasted.active
      const size = new TableGrid(source)
      selectRange(editor, pasted.grid, {
        top: row,
        left: col,
        bottom: row + size.height - 1,
        right: col + size.width - 1,
      })
    }
    return
  }
  editor.run('table.paste', (edit) => {
    const { selection } = edit
    source.removeAttribute('data-copy')
    // Hängt noch im Fragment der Zwischenablage
    source.remove()
    insertBlock(edit, source)
    if (!own) {
      applyLayout(edit, source, layout)
      alignByType(edit, source)
    }
    // Weiterschreiben unter der Tabelle
    const next = source.nextElementSibling
    if (next) edit.setCaret(firstCaretPoint(next))
    else edit.selection = selection
  })
}

/** Tab in Tabellen: nächste bzw. vorherige Zelle; hinter der letzten entsteht eine Zeile. */
export function moveToNextCell(editor: Editor, direction: 1 | -1): boolean {
  const context = cellContext(editor)
  if (!context) return false
  const { grid, table, active } = context
  const order = grid.cells
    .slice()
    .sort((a, b) => a.row - b.row || a.col - b.col)
    .map(({ cell }) => cell)
  const index = order.indexOf(active.cell) + direction
  const target = order[index]
  if (index < 0) return true
  if (target) {
    placeCaret(editor, target)
    return true
  }
  editor.run('table.rowBelow', (edit) => {
    insertRows(edit, table, grid.height)
    caretInCell(edit, table, grid.height, 0)
  })
  return true
}

/** Setzt den Cursor in die Zelle; vorhandener Inhalt ist danach markiert, wie in Excel. */
export function placeCaret(editor: Editor, cell: Cell, selectContent = true): void {
  editor.setCells([])
  const selection = document.getSelection()
  if (selectContent && cellText(cell)) selection?.selectAllChildren(cell)
  else {
    const { node, offset } = firstCaretPoint(cell)
    selection?.collapse(node, offset)
  }
  cell.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

/**
 * Tasten, solange Zellen markiert sind (Excel-Verhalten). `anchor` ist die feste Ecke beim
 * Erweitern mit Umschalt. True = verarbeitet.
 */
export function handleCellKey(
  editor: Editor,
  event: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'ctrlKey' | 'altKey'>,
): boolean {
  const context = cellContext(editor)
  if (!context || editor.cells.length === 0 || event.altKey) return false
  const { grid, range, active, table, cells } = context
  const move = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[
    event.key
  ]
  if (move) {
    const [dr = 0, dc = 0] = move
    if (event.shiftKey) {
      selectRange(editor, grid, extendRange(grid, range, active, dr, dc))
      // Die feste Ecke bleibt die erste Zelle der Liste
      editor.setCells([active.cell, ...editor.cells.filter((cell) => cell !== active.cell)])
      return true
    }
    const row = dr > 0 ? active.row + active.rowSpan : active.row + dr
    const col = dc > 0 ? active.col + active.colSpan : active.col + dc
    const target = grid.at(row, col)
    if (target) editor.setCells([target.cell])
    return true
  }
  switch (event.key) {
    case 'Enter':
    case 'F2':
      placeCaret(editor, active.cell, false)
      document.getSelection()?.selectAllChildren(active.cell)
      document.getSelection()?.collapseToEnd()
      return true
    case 'Escape':
      editor.setCells([])
      return true
    case 'Delete':
    case 'Backspace':
      editor.run('table.clear', (edit) => clearCells(edit, cells))
      editor.setCells(cells)
      return true
    case 'a':
      if (!event.ctrlKey) return false
      selectRange(editor, new TableGrid(table), grid.fullRange)
      return true
  }
  return false
}

function extendRange(
  grid: TableGrid,
  range: CellRange,
  anchor: GridCell,
  dr: number,
  dc: number,
): CellRange {
  const next = { ...range }
  const clampRow = (row: number) => Math.max(0, Math.min(grid.height - 1, row))
  const clampCol = (col: number) => Math.max(0, Math.min(grid.width - 1, col))
  // Es bewegt sich die Seite, die der festen Ecke gegenüberliegt
  if (dr !== 0) {
    if (range.bottom > anchor.row + anchor.rowSpan - 1 || (dr > 0 && range.top === anchor.row)) {
      next.bottom = clampRow(range.bottom + dr)
    } else next.top = clampRow(range.top + dr)
  }
  if (dc !== 0) {
    if (range.right > anchor.col + anchor.colSpan - 1 || (dc > 0 && range.left === anchor.col)) {
      next.right = clampCol(range.right + dc)
    } else next.left = clampCol(range.left + dc)
  }
  return next
}
