// Die Reihenfolge der Spalten ändern, direkt am Spaltenkopf: mit der Maus ziehen oder mit der
// Tastatur schieben. Gerechnet wird mit den sichtbaren Spalten; ausgeblendete bleiben, wo sie sind.
import { type ColumnId, type TaskView, visibleColumns } from './task-view'

export type DropSide = 'before' | 'after'

export interface DropPlace {
  id: ColumnId
  side: DropSide
}

/** Linke und rechte Kante eines Spaltenkopfs */
export interface ColumnBox {
  id: ColumnId
  left: number
  right: number
}

/** Stellt die Spalte direkt vor oder hinter die Zielspalte; ändert sich nichts, bleibt die Ansicht dieselbe */
export function moveColumnBeside(
  view: TaskView,
  id: ColumnId,
  targetId: ColumnId,
  side: DropSide,
): TaskView {
  const moved = view.columns.find((column) => column.id === id)
  const columns = view.columns.filter((column) => column.id !== id)
  const at = columns.findIndex((column) => column.id === targetId)
  if (!moved || at < 0) return view
  columns.splice(side === 'before' ? at : at + 1, 0, moved)
  return columns.every((column, index) => column === view.columns[index])
    ? view
    : { ...view, columns }
}

/** Schiebt die Spalte um eine sichtbare Stelle nach links (-1) oder rechts (1) */
export function stepColumn(view: TaskView, id: ColumnId, direction: 1 | -1): TaskView {
  const shown = visibleColumns(view)
  const neighbour = shown[shown.indexOf(id) + direction]
  if (!shown.includes(id) || !neighbour) return view
  return moveColumnBeside(view, id, neighbour, direction < 0 ? 'before' : 'after')
}

/**
 * @param boxes die sichtbaren Spaltenköpfe von links nach rechts
 * @param x wo der Zeiger steht
 * @returns vor die erste Spalte, deren Mitte rechts vom Zeiger liegt; sonst hinter die letzte
 */
export function dropPlace(boxes: readonly ColumnBox[], x: number): DropPlace | null {
  const last = boxes.at(-1)
  if (!last) return null
  const next = boxes.find((box) => x < (box.left + box.right) / 2)
  return next ? { id: next.id, side: 'before' } : { id: last.id, side: 'after' }
}
