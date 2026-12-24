import { toHex } from '../color'
import type { Edit } from '../editing/edit'
import { replaceElement } from '../format/blocks'
import { type BorderLine, lineToCss } from './cell-style'
import { hasHeaderRow, TableGrid } from './grid'

/** Gestaltung einer ganzen Tabelle. null bei einer Linie = keine Linie. */
export interface TableLayout {
  id: string
  name: string
  header: { background: string; color: string; line: BorderLine | null }
  /** Hintergrund der Zeilen; der zweite Wert ergibt wechselnde Farben */
  rows: readonly [string, string]
  outer: BorderLine | null
  horizontal: BorderLine | null
  vertical: BorderLine | null
}

const line = (color: string, width: 1 | 2 | 3 = 1): BorderLine => ({ width, style: 'solid', color })

/** Mittlere, klare Farben: bleiben auch lesbar, wenn ein Client sie im Dunkelmodus umfärbt. */
export const TABLE_LAYOUTS: readonly TableLayout[] = [
  {
    id: 'plain',
    name: 'Schlicht',
    header: { background: '#eaeef2', color: '', line: line('#afb8c1') },
    rows: ['', ''],
    outer: line('#afb8c1'),
    horizontal: line('#afb8c1'),
    vertical: line('#afb8c1'),
  },
  {
    id: 'lines',
    name: 'Linien',
    header: { background: '', color: '', line: line('#57606a', 2) },
    rows: ['', ''],
    outer: null,
    horizontal: line('#c5ccd3'),
    vertical: null,
  },
  {
    id: 'blue',
    name: 'Blau',
    header: { background: '#1f5fa8', color: '#ffffff', line: line('#1f5fa8') },
    rows: ['#ffffff', '#e8f0fa'],
    outer: line('#9dbbdc'),
    horizontal: line('#c6d8ec'),
    vertical: null,
  },
  {
    id: 'green',
    name: 'Grün',
    header: { background: '#2c7a51', color: '#ffffff', line: line('#2c7a51') },
    rows: ['#ffffff', '#e7f4ec'],
    outer: line('#9ccbb0'),
    horizontal: line('#c5e1d0'),
    vertical: null,
  },
  {
    id: 'dark',
    name: 'Anthrazit',
    header: { background: '#3d444d', color: '#ffffff', line: line('#3d444d') },
    rows: ['#ffffff', '#f0f2f4'],
    outer: line('#8c959f'),
    horizontal: line('#c5ccd3'),
    vertical: line('#c5ccd3'),
  },
  {
    id: 'none',
    name: 'Ohne Rahmen',
    header: { background: '', color: '', line: null },
    rows: ['', ''],
    outer: null,
    horizontal: null,
    vertical: null,
  },
]

export const DEFAULT_LAYOUT = TABLE_LAYOUTS[0] as TableLayout

const CELL_PADDING = '6px 10px'

/** Gestaltet alle Zellen neu. Ausrichtung, Breiten und Inhalt bleiben. */
export function applyLayout(edit: Edit, table: HTMLTableElement, layout: TableLayout): void {
  prepareTable(edit, table)
  const grid = new TableGrid(table)
  const header = hasHeaderRow(table)
  for (const { cell, row, col, rowSpan, colSpan } of grid.cells) {
    const isHeader = header && row === 0
    const lastRow = row + rowSpan - 1
    const below =
      lastRow === grid.height - 1 ? layout.outer : isHeader ? layout.header.line : layout.horizontal
    const above =
      row === 0 ? layout.outer : header && row === 1 ? layout.header.line : layout.horizontal
    const background = isHeader
      ? layout.header.background
      : layout.rows[(row - (header ? 1 : 0)) % 2]
    for (const name of ['bgcolor', 'border']) {
      if (cell.hasAttribute(name)) edit.setAttribute(cell, name, null)
    }
    const styles: Record<string, string> = {
      'border-top': lineToCss(above),
      'border-bottom': lineToCss(below),
      'border-left': lineToCss(col === 0 ? layout.outer : layout.vertical),
      'border-right': lineToCss(col + colSpan === grid.width ? layout.outer : layout.vertical),
      'background-color': background ?? '',
      color: isHeader ? layout.header.color : '',
      padding: CELL_PADDING,
      'vertical-align': cell.style.verticalAlign || 'top',
      'text-align': cell.style.textAlign || cell.getAttribute('align') || 'left',
      'font-weight': isHeader ? 'bold' : cell.tagName === 'TH' ? 'bold' : '',
    }
    for (const [name, value] of Object.entries(styles)) edit.setStyle(cell, name, value || null)
  }
}

function prepareTable(edit: Edit, table: HTMLTableElement): void {
  edit.setStyle(table, 'border-collapse', 'collapse')
  edit.setStyle(table, 'border', null)
  edit.setStyle(table, 'background-color', null)
  for (const name of ['bgcolor', 'rules', 'frame', 'bordercolor']) {
    if (table.hasAttribute(name)) edit.setAttribute(table, name, null)
  }
  for (const name of ['border', 'cellspacing', 'cellpadding']) edit.setAttribute(table, name, '0')
  for (const row of table.rows) {
    if (row.hasAttribute('bgcolor')) edit.setAttribute(row, 'bgcolor', null)
    if (row.style.backgroundColor) edit.setStyle(row, 'background-color', null)
  }
}

/** Liest die Gestaltung einer Tabelle, um sie als Hausstil zu speichern. */
export function captureLayout(table: HTMLTableElement, id: string, name: string): TableLayout {
  const grid = new TableGrid(table)
  const header = hasHeaderRow(table)
  const first = header && grid.height > 1 ? 1 : 0
  const head = grid.at(0, 0)?.cell
  const body = grid.at(first, 0)?.cell
  const second = grid.at(Math.min(first + 1, grid.height - 1), 0)?.cell
  const last = grid.at(grid.height - 1, grid.width - 1)?.cell
  const background = (cell: HTMLElement | undefined) =>
    cell?.style.backgroundColor ? toHex(cell.style.backgroundColor) : ''
  return {
    id,
    name,
    header: {
      background: header ? background(head) : '',
      color: header && head?.style.color ? toHex(head.style.color) : '',
      line: header ? readLine(head, 'bottom') : null,
    },
    rows: [background(body), background(second)],
    outer: readLine(last, 'bottom') ?? readLine(last, 'right'),
    horizontal: first + 1 < grid.height ? readLine(second, 'top') : null,
    vertical: grid.width > 1 ? readLine(body, 'right') : null,
  }
}

function readLine(
  cell: HTMLElement | undefined,
  side: 'top' | 'right' | 'bottom',
): BorderLine | null {
  if (!cell) return null
  const style = cell.style.getPropertyValue(`border-${side}-style`)
  if (!style || style === 'none' || style === 'hidden') return null
  const width = Math.round(Number.parseFloat(cell.style.getPropertyValue(`border-${side}-width`)))
  const known = ['dashed', 'dotted', 'double'].includes(style)
  return {
    width: Math.max(1, Math.min(3, width || 1)) as BorderLine['width'],
    style: known ? (style as BorderLine['style']) : 'solid',
    color: toHex(cell.style.getPropertyValue(`border-${side}-color`) || '#8c959f'),
  }
}

/** Erste Zeile zur Kopfzeile machen oder wieder zur gewöhnlichen Zeile. */
export function toggleHeaderRow(edit: Edit, table: HTMLTableElement, layout: TableLayout): void {
  const tag = hasHeaderRow(table) ? 'td' : 'th'
  for (const cell of [...(table.rows[0]?.cells ?? [])]) {
    const spans = ['rowspan', 'colspan'].map((name) => [name, cell.getAttribute(name)] as const)
    const replacement = replaceElement(edit, cell, tag, cell.getAttribute('style'))
    for (const [name, value] of spans) if (value) edit.setAttribute(replacement, name, value)
    edit.setStyle(replacement, 'font-weight', null)
  }
  applyLayout(edit, table, layout)
}

/** Passt eines der Layouts genau zur Tabelle? Dann bleibt es beim Umschalten der Kopfzeile. */
export function layoutOf(
  table: HTMLTableElement,
  layouts: readonly TableLayout[],
): TableLayout | null {
  const key = ({ header, rows, outer, horizontal, vertical }: TableLayout) =>
    JSON.stringify([hasHeaderRow(table) ? header : null, rows, outer, horizontal, vertical])
  const current = key(captureLayout(table, '', ''))
  return layouts.find((layout) => key(layout) === current) ?? null
}
