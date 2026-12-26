// Eine Aufgabe soll im Tab «Linus-Aufgaben» gezeigt werden (K12.15): die Ansicht, in der ihre
// Zeile sichtbar ist. Geändert wird nur, was die Zeile verdeckt.
import type { Item } from '../calendar/types'
import { rowKey } from '../store/calendar-store'
import { buildTable, type TableContext } from './table'
import { clearFilters, type TaskView } from './task-view'

export interface Revealed {
  task: Item
  view: TaskView
  /**
   * `none`: Die Zeile stand schon da. `opened`: Gruppen sind aufgeklappt. `cleared`: Suche und
   * Filter sind leer, und die Seitenleiste steht auf «Alle Aufgaben».
   */
  change: 'none' | 'opened' | 'cleared'
}

const isShown = (all: Item[], view: TaskView, context: TableContext, key: string): boolean =>
  buildTable(all, view, context).rows.some((row) => row.kind === 'task' && rowKey(row.task) === key)

/**
 * @param key Die Zeile, wie `rowKey` sie nennt: Eine Serie steht als eine Zeile
 * @returns `null`: Diese Aufgabe gibt es im Bestand nicht
 */
export function reveal(
  all: Item[],
  view: TaskView,
  context: TableContext,
  key: string,
): Revealed | null {
  const task = all.find((entry) => rowKey(entry) === key)
  if (!task) return null
  if (isShown(all, view, context, key)) return { task, view, change: 'none' }
  const opened: TaskView = { ...view, collapsed: [] }
  if (isShown(all, opened, context, key)) return { task, view: opened, change: 'opened' }
  const cleared = clearFilters(opened)
  return { task, view: { ...cleared, side: { ...cleared.side, view: 'all' } }, change: 'cleared' }
}
