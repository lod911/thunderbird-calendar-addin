// Aufgaben neben und in den Ansichten (K8.4): was Woche, Tagesspalten und Monat zeigen, und wie
// sich die Aufgabenliste rechts gliedert.
import type { Item } from '../calendar/types'
import { isOverdue } from './day-list'

export interface TaskViewSettings {
  /** Aufgaben stehen auch in den Ansichten, nicht nur in der Aufgabenliste */
  tasksInViews: boolean
  /** Erledigte Aufgaben bleiben sichtbar */
  completedShown: boolean
}

/** Die Einträge für Woche, Tagesspalten und Monat. Termine bleiben immer. */
export const itemsInViews = (items: Item[], settings: TaskViewSettings): Item[] =>
  items.filter(
    (item) =>
      item.type !== 'task' ||
      (settings.tasksInViews && (settings.completedShown || !item.isCompleted)),
  )

export interface TaskListSources {
  /** Alle offenen Aufgaben, die gezeigt werden dürfen */
  openTasks: Item[]
  /** Die Einträge des gezeigten Zeitraums */
  shown: Item[]
  range: { startMs: number; endMs: number }
  nowMs: number
  completedShown: boolean
}

export interface TaskListSections {
  overdue: Item[]
  /** Aufgaben des gezeigten Zeitraums; Überfälliges steht nur unter `overdue` */
  planned: Item[]
  unscheduled: Item[]
}

const byTitle = (a: Item, b: Item) => a.title.localeCompare(b.title)
const byTime = (a: Item, b: Item) => (a.startMs ?? 0) - (b.startMs ?? 0) || byTitle(a, b)
/** Offenes vor Erledigtem */
const byState = (a: Item, b: Item) => Number(a.isCompleted) - Number(b.isCompleted) || byTime(a, b)

export function taskListSections(sources: TaskListSources): TaskListSections {
  const { openTasks, shown, range, nowMs, completedShown } = sources
  const inRange = (task: Item) =>
    task.startMs !== null && task.startMs >= range.startMs && task.startMs < range.endMs
  return {
    overdue: openTasks.filter((task) => isOverdue(task, nowMs)).sort(byTime),
    planned: shown
      .filter(
        (entry) =>
          entry.type === 'task' &&
          inRange(entry) &&
          !isOverdue(entry, nowMs) &&
          (completedShown || !entry.isCompleted),
      )
      .sort(byState),
    unscheduled: openTasks
      .filter((task) => task.startMs === null && !task.isCompleted)
      .sort(byTitle),
  }
}
