import type { Edit } from '../editing/edit'
import { hasHeaderRow } from './grid'

/** Hintergründe der Zeilen, sofern jede Zeile einheitlich ist. */
function rowFills(table: HTMLTableElement): string[] | null {
  const rows = [...table.rows].slice(hasHeaderRow(table) ? 1 : 0)
  const fills = rows.map((row) => {
    const colors = new Set([...row.cells].map((cell) => cell.style.backgroundColor))
    return colors.size === 1 ? ([...colors][0] as string) : null
  })
  return fills.some((fill) => fill === null) ? null : (fills as string[])
}

/** Wechselnde Zeilenfarben («Zebra») als Paar oder null. */
export function stripesOf(table: HTMLTableElement): [string, string] | null {
  const fills = rowFills(table)
  if (!fills || fills.length < 2) return null
  const [odd = '', even = ''] = fills
  const alternates = fills.every((fill, i) => fill === (i % 2 === 0 ? odd : even))
  return odd !== even && alternates ? [odd, even] : null
}

/** Führt eine Strukturänderung aus und stellt danach die wechselnden Zeilenfarben wieder her. */
export function keepStripes(edit: Edit, table: HTMLTableElement, change: () => void): void {
  const stripes = stripesOf(table)
  change()
  if (!stripes || !table.isConnected) return
  const rows = [...table.rows].slice(hasHeaderRow(table) ? 1 : 0)
  rows.forEach((row, index) => {
    for (const cell of row.cells) {
      edit.setStyle(cell, 'background-color', stripes[index % 2] || null)
    }
  })
}
