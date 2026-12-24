// Balken über den Tagen: Zeile «ganztägig» der Woche und die Wochen des Monats.
import type { Item } from '../calendar/types'
import { addMonths, dayDiff, startOfMonth } from '../time/days'
import { addDays, startOfWeek } from '../time/week'
import { isBar, isScheduled } from './day-grid'

export interface BarSegment {
  item: Item
  /** Spalten ab 0, beide inklusive */
  firstColumn: number
  lastColumn: number
  /** Zeile, in der der Balken liegt, ab 0 */
  lane: number
  /** Der Eintrag beginnt vor dem ersten bzw. endet nach dem letzten gezeigten Tag */
  continuesBefore: boolean
  continuesAfter: boolean
}

/** Erster und letzter Kalendertag, an dem der Eintrag als Balken erscheint */
export function barDays(item: Item & { startMs: number; endMs: number }): [number, number] {
  if (!isBar(item)) return [item.startMs, item.startMs]
  // Das Ende ist exklusiv: Mitternacht nach dem letzten Tag
  return [item.startMs, Math.max(item.startMs, item.endMs - 1)]
}

/**
 * Verteilt die Einträge auf Zeilen. Ohne `withTimed` nur Ganztägiges und Termine ab 24 Stunden
 * (Woche), mit `withTimed` jeden Eintrag mit Datum (Monat).
 */
export function layoutBars(
  items: Item[],
  firstDayMs: number,
  dayCount: number,
  { withTimed = false } = {},
): BarSegment[] {
  const segments: BarSegment[] = []
  for (const item of items) {
    if (!isScheduled(item) || (!withTimed && !isBar(item))) continue
    const [first, last] = barDays(item).map((day) => dayDiff(day, firstDayMs)) as [number, number]
    if (last < 0 || first >= dayCount) continue
    segments.push({
      item,
      firstColumn: Math.max(0, first),
      lastColumn: Math.min(dayCount - 1, last),
      lane: 0,
      continuesBefore: first < 0,
      continuesAfter: last >= dayCount,
    })
  }
  const span = (segment: BarSegment) => segment.lastColumn - segment.firstColumn
  segments.sort(
    (a, b) =>
      Number(isBar(b.item)) - Number(isBar(a.item)) ||
      a.firstColumn - b.firstColumn ||
      span(b) - span(a) ||
      (a.item.startMs ?? 0) - (b.item.startMs ?? 0),
  )
  const lanes: BarSegment[][] = []
  for (const segment of segments) {
    const overlaps = (other: BarSegment) =>
      other.lastColumn >= segment.firstColumn && other.firstColumn <= segment.lastColumn
    let lane = 0
    while (lanes[lane]?.some(overlaps)) lane += 1
    lanes[lane] ??= []
    lanes[lane]?.push(segment)
    segment.lane = lane
  }
  return segments
}

/** Die Montage der Wochen, die den Monat von `ms` decken (vier bis sechs) */
export function monthWeeks(ms: number): number[] {
  const nextMonth = addMonths(ms, 1)
  const weeks: number[] = []
  for (let week = startOfWeek(startOfMonth(ms)); week < nextMonth; week = addDays(week, 7)) {
    weeks.push(week)
  }
  return weeks
}
