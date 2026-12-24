// Besetzte und freie Zeit eines Tages: für das Overlay «Wann?» und den Bereich «Zeit finden».
import { isBusy } from '../calendar/busy'
import type { Item } from '../calendar/types'
import { isBar, isScheduled } from '../layout/day-grid'
import { DAY_MS, MINUTE_MS, MINUTES_PER_DAY, startOfDay } from '../time/days'

/** Von und bis, in Minuten ab Mitternacht */
export type Interval = [number, number]

export interface FreeWindow {
  /** Der Teil des Tages, in dem freie Zeit gesucht wird */
  fromMinute: number
  toMinute: number
  /** Kürzere Lücken zählen nicht */
  minMinutes: number
}

export interface Gap {
  startMinute: number
  endMinute: number
  /** Wo «frei 08:00–10:00» steht: der erste Teil, den keine Aufgabe verdeckt; sonst `null` */
  labelMinute: number | null
}

/** Eine Aufgabe ohne Dauer verdeckt im Raster trotzdem eine halbe Stunde */
const TASK_BLOCK_MINUTES = 30
/** So viel Platz braucht die Beschriftung einer Lücke */
const LABEL_MINUTES = 25

function onDay(items: Item[], dayMs: number, type: Item['type']): Interval[] {
  const day = startOfDay(dayMs)
  const intervals: Interval[] = []
  for (const item of items) {
    if (item.type !== type || !isScheduled(item) || isBar(item)) continue
    if (type === 'event' && !isBusy(item)) continue
    // Auch eine Aufgabe ohne Dauer (Beginn gleich Ende) gehört zu ihrem Tag
    const touchesDay = item.startMs < day + DAY_MS && (item.endMs > day || item.startMs >= day)
    if (!touchesDay) continue
    intervals.push([
      Math.max(0, Math.round((item.startMs - day) / MINUTE_MS)),
      Math.min(MINUTES_PER_DAY, Math.round((item.endMs - day) / MINUTE_MS)),
    ])
  }
  return intervals.sort((a, b) => a[0] - b[0])
}

/** Die Zeit, die Termine belegen, zusammengefasst. Aufgaben und Ganztägiges belegen nichts. */
export function busyIntervals(items: Item[], dayMs: number): Interval[] {
  const merged: Interval[] = []
  for (const [start, end] of onDay(items, dayMs, 'event')) {
    const last = merged.at(-1)
    if (last && start <= last[1]) last[1] = Math.max(last[1], end)
    else merged.push([start, end])
  }
  return merged
}

function labelMinute(start: number, end: number, tasks: Interval[]): number | null {
  let minute = start
  for (const [taskStart, taskEnd] of tasks) {
    const covered = Math.max(taskEnd, taskStart + TASK_BLOCK_MINUTES)
    if (covered <= minute || taskStart >= end) continue
    if (taskStart - minute >= LABEL_MINUTES) return minute
    minute = Math.max(minute, covered)
  }
  return end - minute >= LABEL_MINUTES ? minute : null
}

export function freeGaps(items: Item[], dayMs: number, window: FreeWindow): Gap[] {
  const tasks = onDay(items, dayMs, 'task')
  const gaps: Gap[] = []
  const add = (startMinute: number, endMinute: number) => {
    if (endMinute - startMinute < window.minMinutes) return
    gaps.push({ startMinute, endMinute, labelMinute: labelMinute(startMinute, endMinute, tasks) })
  }
  let cursor = window.fromMinute
  for (const [start, end] of busyIntervals(items, dayMs)) {
    add(cursor, Math.min(start, window.toMinute))
    cursor = Math.max(cursor, end)
  }
  add(cursor, window.toMinute)
  return gaps
}
