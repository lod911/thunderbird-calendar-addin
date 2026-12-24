// Der Bereich Heute (V41, V140): was heute ansteht, was überfällig ist und was heute erledigt
// wurde. Ungeplante offene Aufgaben gehören nicht hierher.
import type { Item } from '../calendar/types'
import { describeWhen, formatDateShort, formatTime, type Translate } from '../format/format'
import { startOfDay } from '../time/days'
import { addDays } from '../time/week'
import { itemKey } from '../view-cache/view-cache'

export interface TodayGroups {
  /** Offene Aufgaben, fällig vor heute */
  overdue: Item[]
  /** Offene Aufgaben von heute, auch wenn ihre Uhrzeit schon vorbei ist */
  tasks: Item[]
  /** Termine, die den heutigen Tag berühren */
  events: Item[]
  /** Heute abgehakte Aufgaben, gleich wann sie fällig waren */
  done: Item[]
}

/** Woraus der Bereich liest: der heutige Tag, alle offenen Aufgaben, die heute erledigten */
export interface TodaySources {
  items: Item[]
  openTasks: Item[]
  doneTasks: Item[]
}

/**
 * Überfällig ist eine offene Aufgabe von einem früheren Tag, und eine heutige, deren Uhrzeit
 * vorbei ist. Diese bleibt unter «Aufgaben heute» und trägt nur den Vermerk.
 */
export function isOverdue(item: Item, nowMs: number): boolean {
  if (item.type !== 'task' || item.isCompleted || item.startMs === null) return false
  const today = startOfDay(nowMs)
  const day = startOfDay(item.startMs)
  return day < today || (day === today && !item.isAllDay && item.startMs < nowMs)
}

const byStart = (a: Item, b: Item): number => (a.startMs ?? 0) - (b.startMs ?? 0)
const allDayFirst = (a: Item, b: Item): number =>
  Number(b.isAllDay) - Number(a.isAllDay) || byStart(a, b)

export function todayGroups(sources: TodaySources, nowMs: number): TodayGroups {
  const today = startOfDay(nowMs)
  const tomorrow = addDays(today, 1)
  // Derselbe Eintrag kommt aus mehreren Quellen; es gilt der zuletzt genannte Stand
  const all = new Map<string, Item>()
  for (const entry of [...sources.items, ...sources.openTasks, ...sources.doneTasks]) {
    all.set(itemKey(entry), entry)
  }
  const groups: TodayGroups = { overdue: [], tasks: [], events: [], done: [] }
  const isWide = (entry: Item) =>
    entry.isAllDay || (entry.startMs ?? today) < today || (entry.endMs ?? today) > tomorrow
  for (const entry of all.values()) {
    const { startMs, endMs } = entry
    const day = startMs === null ? null : startOfDay(startMs)
    if (entry.type === 'event') {
      if (startMs === null || endMs === null || startMs >= tomorrow) continue
      if (endMs > today || (endMs === startMs && startMs >= today)) groups.events.push(entry)
    } else if (entry.isCompleted) {
      const { completedMs } = entry
      // Ohne Zeitpunkt des Abhakens (manche Server führen ihn nicht) zählt der Tag der Fälligkeit
      const isToday =
        completedMs === null ? day === today : completedMs >= today && completedMs < tomorrow
      if (isToday) groups.done.push(entry)
    } else if (day !== null && day < today) groups.overdue.push(entry)
    else if (day === today) groups.tasks.push(entry)
  }
  groups.overdue.sort(byStart)
  groups.tasks.sort(allDayFirst)
  groups.events.sort((a, b) => Number(isWide(b)) - Number(isWide(a)) || byStart(a, b))
  groups.done.sort((a, b) => (b.completedMs ?? 0) - (a.completedMs ?? 0) || byStart(a, b))
  return groups
}

export const todayCount = (groups: TodayGroups): number =>
  groups.overdue.length + groups.tasks.length + groups.events.length + groups.done.length

/** Die Zeit in der Zeile der Liste: bei Heutigem nur die Uhrzeit, sonst mit dem Tag */
export function todayRowTime(item: Item, nowMs: number, t: Translate): string {
  const { startMs, endMs } = item
  if (startMs === null || endMs === null) return t('whenUnscheduled')
  const today = startOfDay(nowMs)
  const lastMs = item.isAllDay ? Math.max(startMs, endMs - 1) : endMs
  const time = item.isAllDay ? t('allDay') : formatTime(startMs)
  if (item.type === 'task') {
    return startOfDay(startMs) === today ? time : `${formatDateShort(startMs)}, ${time}`
  }
  if (startOfDay(startMs) !== today || startOfDay(lastMs) !== today) return describeWhen(item, t)
  return item.isAllDay ? time : `${time}–${formatTime(endMs)}`
}
