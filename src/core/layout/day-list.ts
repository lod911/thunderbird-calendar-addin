// Die Einträge eines Tages als Liste: für die Tagesspalten und den Bereich Heute.
import type { Item } from '../calendar/types'
import { isSameDay, startOfDay } from '../time/days'
import { barDays } from './bars'
import { isBar, isScheduled } from './day-grid'

/** Ganztägiges und Mehrtägiges zuoberst, danach nach Uhrzeit */
export function itemsOnDay(items: Item[], dayMs: number): Item[] {
  const day = startOfDay(dayMs)
  return items
    .filter((item) => {
      if (!isScheduled(item)) return false
      if (!isBar(item)) return isSameDay(item.startMs, day)
      const [first, last] = barDays(item)
      return startOfDay(first) <= day && startOfDay(last) >= day
    })
    .sort(
      (a, b) =>
        Number(isBar(b)) - Number(isBar(a)) ||
        (a.startMs ?? 0) - (b.startMs ?? 0) ||
        a.title.localeCompare(b.title),
    )
}

export function countDay(items: Item[]): { events: number; openTasks: number } {
  return {
    events: items.filter((item) => item.type === 'event').length,
    openTasks: items.filter((item) => item.type === 'task' && !item.isCompleted).length,
  }
}

/**
 * Überfällig ist eine offene Aufgabe von einem früheren Tag, und eine heutige, deren Uhrzeit
 * vorbei ist. Die Regel gilt für «Planen» und «Heute» gleich.
 */
export function isOverdue(item: Item, nowMs: number): boolean {
  if (item.type !== 'task' || item.isCompleted || item.startMs === null) return false
  const today = startOfDay(nowMs)
  const day = startOfDay(item.startMs)
  return day < today || (day === today && !item.isAllDay && item.startMs < nowMs)
}
