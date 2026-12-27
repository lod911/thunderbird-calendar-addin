// Die Ansichten im Bereich «Zeit finden»: Tag, Woche, Monat. `dayMs` ist immer der erste gezeigte
// Tag, im Monat der Erste. Nach dem tageweisen Scrollen beginnt die Woche an einem beliebigen Tag.
import { formatDateLong, formatMonthTitle } from '../format/format'
import { pickRange } from '../pick/pick'
import type { FindTimeStartOnly, FindTimeView } from '../settings/settings'
import { addMonths, startOfDay, startOfMonth } from '../time/days'
import { addDays, startOfWeek } from '../time/week'
import { findTitle } from './slots'

export function viewStart(view: FindTimeView, ms: number): number {
  if (view === 'day') return startOfDay(ms)
  return view === 'week' ? startOfWeek(ms) : startOfMonth(ms)
}

export const viewRange = (view: FindTimeView, dayMs: number): { startMs: number; endMs: number } =>
  view === 'week' ? { startMs: dayMs, endMs: addDays(dayMs, 7) } : pickRange(view, dayMs)

/** Blättern mit den Pfeilen; die Woche rastet dabei wieder auf Montag ein */
export function viewStepped(view: FindTimeView, dayMs: number, direction: 1 | -1): number {
  if (view === 'day') return addDays(dayMs, direction)
  if (view === 'month') return addMonths(startOfMonth(dayMs), direction)
  const monday = startOfWeek(dayMs)
  return direction < 0 && monday < dayMs ? monday : addDays(monday, 7 * direction)
}

/** Der Beginn in der neuen Ansicht: bei heute, wenn heute zu sehen war, sonst beim Gezeigten */
export function viewSwitched(
  from: FindTimeView,
  to: FindTimeView,
  dayMs: number,
  nowMs: number,
): number {
  const endMs = from === 'month' ? addMonths(dayMs, 1) : viewRange(from, dayMs).endMs
  if (nowMs >= dayMs && nowMs < endMs) return viewStart(to, nowMs)
  // Eine Woche über zwei Monate gehört zu dem, in dem ihr grösserer Teil liegt
  return viewStart(to, from === 'week' && to === 'month' ? addDays(dayMs, 3) : dayMs)
}

export function viewTitle(view: FindTimeView, dayMs: number): string {
  if (view === 'day') return formatDateLong(dayMs)
  return view === 'week' ? findTitle(dayMs) : formatMonthTitle(dayMs)
}

/** Ob neue Vorschläge in dieser Ansicht nach der Einstellung nur die Startzeit nennen */
export const isStartOnly = (setting: FindTimeStartOnly, view: FindTimeView): boolean =>
  setting === 'always' || setting === view
