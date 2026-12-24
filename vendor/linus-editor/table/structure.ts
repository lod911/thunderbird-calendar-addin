import { ensurePlaceholder, firstCaretPoint, isBlank } from '../editing/delete-range'
import { parentOf } from '../editing/dom'
import type { Edit } from '../editing/edit'
import { type CellRange, cellText, type GridCell, hasHeaderRow, TableGrid } from './grid'
import { keepStripes } from './stripes'

type Cell = HTMLTableCellElement

/** Setzt den Cursor in die Zelle an dieser Stelle (oder die nächstgelegene). */
export function caretInCell(edit: Edit, table: HTMLTableElement, row: number, col: number): void {
  const grid = new TableGrid(table)
  const clamp = (value: number, size: number) => Math.max(0, Math.min(value, size - 1))
  const info = grid.at(clamp(row, grid.height), clamp(col, grid.width))
  if (info) edit.setCaret(firstCaretPoint(info.cell))
}

/** Neue leere Zelle im Aussehen einer bestehenden. */
export function emptyCellLike(edit: Edit, like: Element | null, tag?: 'td' | 'th'): Cell {
  const name = tag ?? (like?.tagName === 'TH' ? 'th' : 'td')
  const cell = edit.root.ownerDocument.createElement(name)
  const style = like?.getAttribute('style')
  if (style) cell.setAttribute('style', style)
  for (const attribute of ['bgcolor', 'align', 'valign', 'width']) {
    const value = like?.getAttribute(attribute)
    if (value) cell.setAttribute(attribute, value)
  }
  return cell
}

export function setSpan(edit: Edit, cell: Element, name: 'rowspan' | 'colspan', value: number) {
  edit.setAttribute(cell, name, value > 1 ? String(value) : null)
}

function place(edit: Edit, cell: Cell, row: Node, before: Node | null): void {
  edit.insertNode(cell, row, before)
  ensurePlaceholder(edit, cell)
}

/** Ergänzt fehlende Zellen, damit jede Stelle des Rasters belegt ist. */
export function completeGrid(edit: Edit, table: HTMLTableElement): TableGrid {
  let grid = new TableGrid(table)
  let changed = false
  for (let row = 0; row < grid.height; row++) {
    const tr = grid.rows[row] as HTMLTableRowElement
    const missing = Array.from({ length: grid.width }, (_, col) => col).filter(
      (col) => !grid.at(row, col),
    )
    for (const col of missing) {
      const like = grid.at(row, col - 1)?.cell ?? null
      place(edit, emptyCellLike(edit, like), tr, grid.ownCellFrom(row, col))
      changed = true
    }
  }
  if (changed) grid = new TableGrid(table)
  return grid
}

/**
 * Fügt leere Zeilen vor `at` ein, im Aussehen der Zeile `like`. Verbundene Zellen, die über
 * die Stelle hinweggehen, werden verlängert.
 */
export function insertRows(
  edit: Edit,
  table: HTMLTableElement,
  at: number,
  count = 1,
  like = Math.max(0, at - 1),
): void {
  keepStripes(edit, table, () => {
    const grid = completeGrid(edit, table)
    const header = hasHeaderRow(table)
    // Eine Zeile unter der Kopfzeile soll wie eine normale Zeile aussehen
    const source = header && like === 0 && grid.height > 1 ? 1 : Math.min(like, grid.height - 1)
    const crossing = new Set<GridCell>()
    const columns: number[] = []
    for (let col = 0; col < grid.width; col++) {
      const above = grid.at(at - 1, col)
      if (above && above === grid.at(at, col)) crossing.add(above)
      else columns.push(col)
    }
    for (const info of crossing) setSpan(edit, info.cell, 'rowspan', info.rowSpan + count)
    const next = grid.rows[at] ?? null
    const previous = grid.rows[at - 1] ?? null
    const parent = parentOf((next ?? previous) as Node)
    const reference = next ?? (previous as Node).nextSibling
    for (let i = 0; i < count; i++) {
      const tr = edit.root.ownerDocument.createElement('tr')
      edit.insertNode(tr, parent, reference)
      for (const col of columns) {
        const tag = grid.at(source, col)?.cell.tagName === 'TH' && source > 0 ? 'th' : 'td'
        place(edit, emptyCellLike(edit, grid.at(source, col)?.cell ?? null, tag), tr, null)
      }
    }
  })
}

/** Fügt leere Spalten vor `at` ein, im Aussehen der Spalte `like`. */
export function insertColumns(
  edit: Edit,
  table: HTMLTableElement,
  at: number,
  count = 1,
  like = Math.max(0, at - 1),
): void {
  const grid = completeGrid(edit, table)
  const extended = new Set<GridCell>()
  for (let row = 0; row < grid.height; row++) {
    const left = grid.at(row, at - 1)
    if (left && left === grid.at(row, at)) {
      extended.add(left)
      continue
    }
    const source = grid.at(row, Math.min(like, grid.width - 1))
    // Verbundene Vorlage: nur ihre erste Zeile bekommt neue Zellen mit gleicher Höhe nicht nötig
    const before = grid.ownCellFrom(row, at)
    for (let i = 0; i < count; i++) {
      place(
        edit,
        emptyCellLike(edit, source?.cell ?? null),
        grid.rows[row] as HTMLTableRowElement,
        before,
      )
    }
  }
  for (const info of extended) setSpan(edit, info.cell, 'colspan', info.colSpan + count)
}

/** Löscht Zeilen; bleibt keine übrig, verschwindet die ganze Tabelle. */
export function deleteRows(edit: Edit, table: HTMLTableElement, top: number, bottom = top): void {
  if (top <= 0 && bottom >= table.rows.length - 1) {
    deleteTable(edit, table)
    return
  }
  keepStripes(edit, table, () => {
    const grid = completeGrid(edit, table)
    for (const info of [...grid.cells].reverse()) {
      const last = info.row + info.rowSpan - 1
      const removed = Math.min(last, bottom) - Math.max(info.row, top) + 1
      if (removed <= 0 || removed === info.rowSpan) continue
      setSpan(edit, info.cell, 'rowspan', info.rowSpan - removed)
      if (info.row >= top) {
        // Beginnt im gelöschten Bereich, reicht aber weiter: rutscht in die nächste Zeile
        const target = grid.rows[bottom + 1] as HTMLTableRowElement
        edit.moveNode(info.cell, target, grid.ownCellFrom(bottom + 1, info.col))
      }
    }
    for (let row = bottom; row >= top; row--) edit.removeNode(grid.rows[row] as Node)
    dropEmptySections(edit, table)
  })
}

export function deleteColumns(
  edit: Edit,
  table: HTMLTableElement,
  left: number,
  right = left,
): void {
  const grid = completeGrid(edit, table)
  if (left <= 0 && right >= grid.width - 1) {
    deleteTable(edit, table)
    return
  }
  for (const info of grid.cells) {
    const last = info.col + info.colSpan - 1
    const removed = Math.min(last, right) - Math.max(info.col, left) + 1
    if (removed <= 0) continue
    if (removed === info.colSpan) edit.removeNode(info.cell)
    else setSpan(edit, info.cell, 'colspan', info.colSpan - removed)
  }
  const cols = [...table.querySelectorAll(':scope > colgroup > col')]
  for (const col of cols.slice(left, right + 1)) edit.removeNode(col)
  collapseEmptyRows(edit, table)
}

function dropEmptySections(edit: Edit, table: HTMLTableElement): void {
  for (const section of table.querySelectorAll(':scope > thead, :scope > tbody, :scope > tfoot')) {
    if (!section.querySelector('tr')) edit.removeNode(section)
  }
}

/** Entfernt die Tabelle; an ihrer Stelle bleibt ein leerer Absatz für den Cursor. */
export function deleteTable(edit: Edit, table: Element): void {
  const wrapper = mobileWrapperOf(table)
  const target = wrapper ?? table
  const paragraph = edit.root.ownerDocument.createElement('p')
  edit.insertNode(paragraph, parentOf(target), target)
  edit.removeNode(target)
  ensurePlaceholder(edit, paragraph)
  edit.setCaret(firstCaretPoint(paragraph))
}

/** Hülle, mit der breite Tabellen auf dem Handy seitlich scrollen (S4.5). */
export function mobileWrapperOf(table: Element): HTMLElement | null {
  const parent = table.parentElement
  const isWrapper =
    parent?.tagName === 'DIV' && parent.style.overflowX === 'auto' && parent.childElementCount === 1
  return isWrapper ? parent : null
}

/** Verbindet die Zellen im Rechteck; ihr Inhalt wird zeilenweise zusammengelegt. */
export function mergeCells(edit: Edit, table: HTMLTableElement, wanted: CellRange): Cell | null {
  const grid = completeGrid(edit, table)
  const range = grid.rangeOf(grid.cellsIn(wanted).map(({ cell }) => cell))
  if (!range) return null
  const [first, ...others] = grid.cellsIn(range)
  if (!first || others.length === 0) return first?.cell ?? null
  const { cell } = first
  for (const other of others) {
    if (!isBlank(other.cell) && cellText(other.cell) !== '') {
      if (isBlank(cell) && cellText(cell) === '') {
        for (const node of [...cell.childNodes]) edit.removeNode(node)
      } else edit.insertNode(edit.root.ownerDocument.createElement('br'), cell, null)
      edit.moveChildren(other.cell, cell, null)
    }
    edit.removeNode(other.cell)
  }
  setSpan(edit, cell, 'rowspan', range.bottom - range.top + 1)
  setSpan(edit, cell, 'colspan', range.right - range.left + 1)
  edit.setStyle(cell, 'width', null)
  collapseEmptyRows(edit, table)
  edit.setCaret(firstCaretPoint(cell))
  return cell
}

/** Zeilen ganz ohne eigene Zelle stellen manche Clients falsch dar: auflösen. */
function collapseEmptyRows(edit: Edit, table: HTMLTableElement): void {
  for (let row = table.rows.length - 1; row >= 0; row--) {
    const grid = new TableGrid(table)
    const tr = grid.rows[row] as HTMLTableRowElement
    if (tr.cells.length > 0) continue
    const covering = new Set(grid.cellsIn(grid.rowRange(row)))
    for (const info of covering) setSpan(edit, info.cell, 'rowspan', info.rowSpan - 1)
    edit.removeNode(tr)
  }
}

/**
 * Teilt eine Zelle: verbundene in ihre ursprünglichen Teile, einfache in zwei Hälften
 * (nebeneinander oder untereinander), ohne dass sich der Rest der Tabelle verschiebt.
 */
export function splitCell(edit: Edit, cell: Cell, direction: 'columns' | 'rows' = 'columns'): void {
  const table = cell.closest('table')
  if (!table) return
  const grid = completeGrid(edit, table)
  const info = grid.find(cell)
  if (!info) return
  const { row, col, rowSpan, colSpan } = info
  if (rowSpan > 1 || colSpan > 1) {
    setSpan(edit, cell, 'rowspan', 1)
    setSpan(edit, cell, 'colspan', 1)
    for (let r = row; r < row + rowSpan; r++) {
      const tr = grid.rows[r] as HTMLTableRowElement
      const before = grid.ownCellFrom(r, col + colSpan)
      for (let c = col; c < col + colSpan; c++) {
        if (r !== row || c !== col) place(edit, emptyCellLike(edit, cell), tr, before)
      }
    }
    return
  }
  if (direction === 'columns') {
    for (const other of grid.cellsIn(grid.columnRange(col))) {
      if (other.cell !== cell) setSpan(edit, other.cell, 'colspan', other.colSpan + 1)
    }
    halveWidth(edit, cell)
    place(edit, emptyCellLike(edit, cell), parentOf(cell), cell.nextSibling)
    return
  }
  for (const other of grid.cellsIn(grid.rowRange(row))) {
    if (other.cell !== cell) setSpan(edit, other.cell, 'rowspan', other.rowSpan + 1)
  }
  const tr = edit.root.ownerDocument.createElement('tr')
  const current = grid.rows[row] as HTMLTableRowElement
  edit.insertNode(tr, parentOf(current), current.nextSibling)
  place(edit, emptyCellLike(edit, cell), tr, null)
}

function halveWidth(edit: Edit, cell: Cell): void {
  const width = Number.parseFloat(cell.style.width)
  if (cell.style.width.endsWith('px') && width > 40) {
    edit.setStyle(cell, 'width', `${Math.round(width / 2)}px`)
  }
}

/** Warum sich ein Bereich nicht verschieben lässt: Er würde verbundene Zellen zerreissen. */
export const canMoveRows = (grid: TableGrid, top: number, bottom: number, to: number) =>
  !grid.isRowCut(top) && !grid.isRowCut(bottom + 1) && !grid.isRowCut(to)

export const canMoveColumns = (grid: TableGrid, left: number, right: number, to: number) =>
  !grid.isColumnCut(left) && !grid.isColumnCut(right + 1) && !grid.isColumnCut(to)

/** Verschiebt (oder kopiert) Zeilen vor die Zeile `to`. Liefert die neue erste Zeile oder null. */
export function moveRows(
  edit: Edit,
  table: HTMLTableElement,
  top: number,
  bottom: number,
  to: number,
  copy = false,
): number | null {
  const grid = completeGrid(edit, table)
  if (!canMoveRows(grid, top, bottom, to)) return null
  if (!copy && to >= top && to <= bottom + 1) return null
  const header = hasHeaderRow(table)
  // Eine gewöhnliche Zeile rutscht nie über die Kopfzeile
  const target = header && to === 0 ? 1 : to
  if (!copy && header && top === 0) return null
  keepStripes(edit, table, () => {
    const reference = grid.rows[target] ?? null
    const parent = parentOf((reference ?? grid.rows[grid.height - 1]) as Node)
    for (const row of grid.rows.slice(top, bottom + 1)) {
      if (copy) edit.insertNode(row.cloneNode(true), parent, reference)
      else edit.moveNode(row, parent, reference)
    }
    dropEmptySections(edit, table)
  })
  return !copy && target > bottom ? target - (bottom - top + 1) : target
}

export function moveColumns(
  edit: Edit,
  table: HTMLTableElement,
  left: number,
  right: number,
  to: number,
  copy = false,
): number | null {
  const grid = completeGrid(edit, table)
  if (!canMoveColumns(grid, left, right, to)) return null
  if (!copy && to >= left && to <= right + 1) return null
  for (let row = 0; row < grid.height; row++) {
    const before = grid.ownCellFrom(row, to)
    const own = grid.cells.filter(
      (info) => info.row === row && info.col >= left && info.col <= right,
    )
    for (const { cell } of own) {
      const tr = grid.rows[row] as Node
      if (copy) edit.insertNode(cell.cloneNode(true), tr, before)
      else edit.moveNode(cell, tr, before)
    }
  }
  return !copy && to > right ? to - (right - left + 1) : to
}

/** Ordnet die Zeilen ab `first` neu; `order` zählt ab dieser Zeile. */
export function reorderRows(
  edit: Edit,
  table: HTMLTableElement,
  first: number,
  order: readonly number[],
): void {
  keepStripes(edit, table, () => {
    const rows = [...table.rows].slice(first, first + order.length)
    const [head] = rows
    if (!head) return
    const marker = edit.root.ownerDocument.createComment('')
    const parent = parentOf(head)
    edit.insertNode(marker, parent, head)
    for (const index of order) edit.moveNode(rows[index] as Node, parent, marker)
    edit.removeNode(marker)
    dropEmptySections(edit, table)
  })
}
