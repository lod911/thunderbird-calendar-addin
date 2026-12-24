import { contrast, parseColor, readableTextColor, TEXT_DARK } from '../color'
import type { Edit } from '../editing/edit'
import { type CellRange, TableGrid } from './grid'

type Cell = HTMLTableCellElement

export type BorderPreset =
  | 'all'
  | 'outer'
  | 'inner'
  | 'horizontal'
  | 'vertical'
  | 'top'
  | 'bottom'
  | 'left'
  | 'right'
  | 'none'

export type Side = 'top' | 'right' | 'bottom' | 'left'

export interface BorderLine {
  width: 1 | 2 | 3
  style: 'solid' | 'dashed' | 'dotted' | 'double'
  color: string
}

export const DEFAULT_LINE: BorderLine = { width: 1, style: 'solid', color: '#8c959f' }

/**
 * Doppelte Linien brauchen mindestens 3 Pixel, sonst sieht man nur eine. Ohne Linie mit
 * Breite 0: Gecko schreibt blosses `none` als `medium`, was Outlook als Linie versteht.
 */
export function lineToCss(line: BorderLine | null): string {
  if (!line) return '0px none'
  const width = line.style === 'double' ? Math.max(3, line.width) : line.width
  return `${width}px ${line.style} ${line.color}`
}

const OPPOSITE: Record<Side, Side> = { top: 'bottom', right: 'left', bottom: 'top', left: 'right' }

/**
 * Setzt eine Kante einer Zelle. Die Kante gehört auch dem Nachbarn: Beide bekommen denselben
 * Wert, sonst entscheidet jeder Client anders, welche Linie gewinnt.
 */
export function setEdge(
  edit: Edit,
  grid: TableGrid,
  cell: Cell,
  side: Side,
  line: BorderLine | null,
): void {
  const value = lineToCss(line)
  const info = grid.find(cell)
  if (!info) return
  const { row, col, rowSpan, colSpan } = info
  edit.setStyle(cell, `border-${side}`, value)
  const outside: CellRange = {
    top: side === 'top' ? row - 1 : side === 'bottom' ? row + rowSpan : row,
    bottom: side === 'top' ? row - 1 : side === 'bottom' ? row + rowSpan : row + rowSpan - 1,
    left: side === 'left' ? col - 1 : side === 'right' ? col + colSpan : col,
    right: side === 'left' ? col - 1 : side === 'right' ? col + colSpan : col + colSpan - 1,
  }
  for (const neighbor of grid.cellsIn(outside)) {
    edit.setStyle(neighbor.cell, `border-${OPPOSITE[side]}`, value)
  }
}

export function setBorders(
  edit: Edit,
  table: HTMLTableElement,
  range: CellRange,
  preset: BorderPreset,
  line: BorderLine,
): void {
  const grid = new TableGrid(table)
  if (table.style.borderCollapse !== 'collapse') edit.setStyle(table, 'border-collapse', 'collapse')
  for (const info of grid.cellsIn(range)) {
    const at: Record<Side, boolean> = {
      top: info.row <= range.top,
      left: info.col <= range.left,
      bottom: info.row + info.rowSpan - 1 >= range.bottom,
      right: info.col + info.colSpan - 1 >= range.right,
    }
    for (const side of ['top', 'right', 'bottom', 'left'] as const) {
      const isOuter = at[side]
      const isHorizontal = side === 'top' || side === 'bottom'
      const applies =
        preset === 'all' ||
        preset === 'none' ||
        (preset === 'outer' && isOuter) ||
        (preset === 'inner' && !isOuter) ||
        (preset === 'horizontal' && !isOuter && isHorizontal) ||
        (preset === 'vertical' && !isOuter && !isHorizontal) ||
        (preset === side && isOuter)
      if (applies) setEdge(edit, grid, info.cell, side, preset === 'none' ? null : line)
    }
  }
}

/** Zellfarbe setzen (null entfernt sie); die Textfarbe bleibt dabei immer lesbar. */
export function fillCells(edit: Edit, cells: readonly Cell[], color: string | null): void {
  for (const cell of cells) {
    edit.setAttribute(cell, 'bgcolor', null)
    edit.setStyle(cell, 'background-color', color)
    ensureReadableText(edit, cell)
  }
}

export function ensureReadableText(edit: Edit, cell: Cell): void {
  const background = cell.style.backgroundColor
  const fill = parseColor(background)
  if (!fill) {
    // Helle Schrift war nur für den dunklen Hintergrund da
    if (cell.style.color) edit.setStyle(cell, 'color', null)
    return
  }
  const text = parseColor(cell.style.color || TEXT_DARK)
  if (text && contrast(fill, text) >= 4.5) return
  const readable = readableTextColor(background)
  edit.setStyle(cell, 'color', readable === TEXT_DARK ? null : readable)
}

/** Schreibt die Spaltenbreiten (Pixel) in alle Zellen; verbundene bekommen die Summe. */
export function setColumnWidths(
  edit: Edit,
  table: HTMLTableElement,
  widths: readonly number[],
): void {
  const grid = new TableGrid(table)
  for (const { cell, col, colSpan } of grid.cells) {
    if (cell.hasAttribute('width')) edit.setAttribute(cell, 'width', null)
    if (colSpan > 1) {
      edit.setStyle(cell, 'width', null)
      continue
    }
    edit.setStyle(cell, 'width', `${Math.round(widths[col] ?? 0)}px`)
  }
  for (const col of table.querySelectorAll(':scope > colgroup')) edit.removeNode(col)
  if (table.hasAttribute('width')) edit.setAttribute(table, 'width', null)
  if (table.style.width) edit.setStyle(table, 'width', null)
}

export function setRowHeight(edit: Edit, table: HTMLTableElement, row: number, height: number) {
  const grid = new TableGrid(table)
  const tr = grid.rows[row]
  if (!tr) return
  if (tr.hasAttribute('height')) edit.setAttribute(tr, 'height', null)
  if (tr.style.height) edit.setStyle(tr, 'height', null)
  for (const { cell, row: own, rowSpan } of grid.cellsIn(grid.rowRange(row))) {
    if (own !== row || rowSpan > 1) continue
    if (cell.hasAttribute('height')) edit.setAttribute(cell, 'height', null)
    edit.setStyle(cell, 'height', `${Math.round(height)}px`)
  }
}

/** Aktuelle Breiten der Spalten, so wie sie gezeichnet sind (Inhaltsbreite in Pixel). */
export function measureColumnWidths(table: HTMLTableElement): number[] {
  const grid = new TableGrid(table)
  return Array.from({ length: grid.width }, (_, col) => {
    const own = grid.cells.find((info) => info.col === col && info.colSpan === 1)
    if (own) return Number.parseFloat(getComputedStyle(own.cell).width)
    const spanning = grid.cells.find((info) => info.col <= col && info.col + info.colSpan > col)
    return spanning ? spanning.cell.clientWidth / spanning.colSpan : 80
  })
}

/** Vertikale Ausrichtung in der Zelle. */
export function setVerticalAlign(edit: Edit, cells: readonly Cell[], value: string): void {
  for (const cell of cells) {
    if (cell.hasAttribute('valign')) edit.setAttribute(cell, 'valign', null)
    edit.setStyle(cell, 'vertical-align', value)
  }
}
