/** Rechteck aus Zeilen und Spalten, beide Grenzen eingeschlossen. */
export interface CellRange {
  top: number
  left: number
  bottom: number
  right: number
}

/** Eine Zelle mit ihrer Lage im Raster. */
export interface GridCell {
  cell: HTMLTableCellElement
  row: number
  col: number
  rowSpan: number
  colSpan: number
}

/**
 * Raster einer Tabelle: löst verbundene Zellen in Zeile/Spalte auf. Momentaufnahme;
 * nach jeder Strukturänderung neu erzeugen.
 */
export class TableGrid {
  readonly rows: readonly HTMLTableRowElement[]
  readonly width: number
  private readonly slots: (GridCell | undefined)[][]
  private readonly byCell = new Map<HTMLTableCellElement, GridCell>()

  constructor(readonly table: HTMLTableElement) {
    this.rows = [...table.rows]
    this.slots = this.rows.map(() => [])
    this.rows.forEach((tr, row) => {
      let col = 0
      for (const cell of tr.cells) {
        while (this.slots[row]?.[col]) col++
        const colSpan = Math.max(1, cell.colSpan)
        // rowspan=0 heisst «bis zum Ende»
        const rowSpan = Math.min(cell.rowSpan || Infinity, this.rows.length - row)
        const entry: GridCell = { cell, row, col, rowSpan, colSpan }
        this.byCell.set(cell, entry)
        for (let r = row; r < row + rowSpan; r++) {
          for (let c = col; c < col + colSpan; c++) (this.slots[r] as GridCell[])[c] ??= entry
        }
        col += colSpan
      }
    })
    this.width = Math.max(0, ...this.slots.map((slots) => slots.length))
  }

  get height(): number {
    return this.rows.length
  }

  at(row: number, col: number): GridCell | null {
    return this.slots[row]?.[col] ?? null
  }

  find(cell: Element | null): GridCell | null {
    return this.byCell.get(cell as HTMLTableCellElement) ?? null
  }

  get cells(): GridCell[] {
    return [...this.byCell.values()]
  }

  /** Kleinstes Rechteck um die Zellen, das keine verbundene Zelle zerschneidet. */
  rangeOf(cells: Iterable<Element>): CellRange | null {
    const infos = [...cells].map((cell) => this.find(cell)).filter((info) => info !== null)
    const [first] = infos
    if (!first) return null
    const range = { top: first.row, left: first.col, bottom: first.row, right: first.col }
    for (const info of infos) grow(range, info)
    for (let changed = true; changed; ) {
      const before = JSON.stringify(range)
      for (const info of this.cellsIn(range)) grow(range, info)
      changed = JSON.stringify(range) !== before
    }
    return range
  }

  /** Alle Zellen, die das Rechteck berührt, in Lesereihenfolge. */
  cellsIn({ top, left, bottom, right }: CellRange): GridCell[] {
    const found = new Set<GridCell>()
    for (let row = top; row <= bottom; row++) {
      for (let col = left; col <= right; col++) {
        const info = this.at(row, col)
        if (info) found.add(info)
      }
    }
    return [...found]
  }

  rowRange(top: number, bottom = top): CellRange {
    return { top, bottom, left: 0, right: this.width - 1 }
  }

  columnRange(left: number, right = left): CellRange {
    return { left, right, top: 0, bottom: this.height - 1 }
  }

  get fullRange(): CellRange {
    return { top: 0, left: 0, bottom: this.height - 1, right: this.width - 1 }
  }

  /** Geht eine verbundene Zelle über die Grenze vor dieser Zeile hinweg? */
  isRowCut(row: number): boolean {
    if (row <= 0 || row >= this.height) return false
    return this.cells.some((info) => info.row < row && info.row + info.rowSpan > row)
  }

  isColumnCut(col: number): boolean {
    if (col <= 0 || col >= this.width) return false
    return this.cells.some((info) => info.col < col && info.col + info.colSpan > col)
  }

  /** Erste eigene Zelle der Zeile ab Spalte `col`: Einfügestelle im HTML. */
  ownCellFrom(row: number, col: number): HTMLTableCellElement | null {
    return this.cells.find((info) => info.row === row && info.col >= col)?.cell ?? null
  }

  /** Sichtbarer Text aller Zellen als Matrix; verbundene Zellen nur an ihrer ersten Stelle. */
  texts(): string[][] {
    return this.rows.map((_, row) =>
      Array.from({ length: this.width }, (_, col) => {
        const info = this.at(row, col)
        return info && info.row === row && info.col === col ? cellText(info.cell) : ''
      }),
    )
  }
}

function grow(range: CellRange, info: GridCell): void {
  range.top = Math.min(range.top, info.row)
  range.left = Math.min(range.left, info.col)
  range.bottom = Math.max(range.bottom, info.row + info.rowSpan - 1)
  range.right = Math.max(range.right, info.col + info.colSpan - 1)
}

/** Text einer Zelle; Zeilenumbrüche bleiben als «\n». */
export function cellText(cell: Element): string {
  const copy = cell.cloneNode(true) as Element
  for (const br of copy.querySelectorAll('br')) br.replaceWith('\n')
  for (const block of copy.querySelectorAll('p, div, li, h1, h2, h3')) block.append('\n')
  return (copy.textContent ?? '').replaceAll('\u00a0', ' ').trim()
}

/** Echte Tabelle: Blöcke (Code, Zitat, Hinweis, Button) sind intern auch Tabellen. */
export const DATA_TABLE = 'table:not([role="presentation"])'

/** Steht eine Kopfzeile in der ersten Zeile? */
export function hasHeaderRow(table: HTMLTableElement): boolean {
  const cells = [...(table.rows[0]?.cells ?? [])]
  return cells.length > 0 && cells.every((cell) => cell.tagName === 'TH')
}
