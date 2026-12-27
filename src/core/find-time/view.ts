// Die Ansichten im Bereich «Zeit finden»: Tag, Woche, Monat. Blättern, Scrollen und der Wechsel
// der Ansicht verhalten sich wie im Bereich «Planen».
import { formatDateLong, formatMonthTitle } from '../format/format'
import { anchorMonth, type PlanPosition, positionAt } from '../layout/plan-position'
import type { FindTimeStartOnly, FindTimeView } from '../settings/settings'
import { addMonths, startOfDay } from '../time/days'
import { addDays, startOfWeek } from '../time/week'
import { findTitle } from './slots'

export interface FindPosition {
  view: FindTimeView
  /**
   * Erster gezeigter Tag. Nach dem Scrollen beginnt die Woche an einem beliebigen Tag; im Monat
   * ist es immer ein Montag.
   */
  dayMs: number
  /** Gezeigte Wochen: im Monat vier bis sechs, sonst eine */
  weekCount: number
}

const asPlan = ({ dayMs, weekCount }: FindPosition): PlanPosition => ({
  view: 'month',
  firstDayMs: dayMs,
  weekCount,
})

/** Die Ansicht, ausgerichtet auf den Tag, die Woche oder den Monat von `ms` */
export function viewAt(view: FindTimeView, ms: number): FindPosition {
  if (view === 'month') {
    const { firstDayMs, weekCount } = positionAt('month', ms)
    return { view, dayMs: firstDayMs, weekCount }
  }
  return { view, dayMs: view === 'day' ? startOfDay(ms) : startOfWeek(ms), weekCount: 1 }
}

/** Der Monat, zu dem das Gezeigte gehört: im Monat der mit den meisten sichtbaren Tagen */
export const viewMonth = (position: FindPosition): number =>
  anchorMonth(position.view === 'month' ? asPlan(position) : { ...asPlan(position), view: 'week' })

export function viewRange({ view, dayMs, weekCount }: FindPosition): {
  startMs: number
  endMs: number
} {
  return { startMs: dayMs, endMs: addDays(dayMs, view === 'day' ? 1 : 7 * weekCount) }
}

/** Die Montage der Wochen, die der Monat zeigt */
export const viewWeeks = ({ dayMs, weekCount }: FindPosition): number[] =>
  Array.from({ length: weekCount }, (_, index) => addDays(dayMs, 7 * index))

/** Blättern mit den Pfeilen: Die Woche rastet wieder auf Montag ein, der Monat zeigt sich ganz */
export function viewStepped(position: FindPosition, direction: 1 | -1): FindPosition {
  const { view, dayMs } = position
  if (view === 'day') return { ...position, dayMs: addDays(dayMs, direction) }
  if (view === 'month') return viewAt(view, addMonths(viewMonth(position), direction))
  const monday = startOfWeek(dayMs)
  return {
    ...position,
    dayMs: direction < 0 && monday < dayMs ? monday : addDays(monday, 7 * direction),
  }
}

/** Mausrad: in der Woche ein Tag, im Monat eine Woche */
export const viewScrolled = (position: FindPosition, direction: number): FindPosition => ({
  ...position,
  dayMs: addDays(position.dayMs, position.view === 'month' ? 7 * direction : direction),
})

/** Die neue Ansicht: bei heute, wenn heute zu sehen war, sonst beim Gezeigten */
export function viewSwitched(
  position: FindPosition,
  to: FindTimeView,
  nowMs: number,
): FindPosition {
  const { view, dayMs } = position
  const { startMs, endMs } = viewRange(position)
  if (nowMs >= startMs && nowMs < endMs) return viewAt(to, nowMs)
  if (view === 'month') return viewAt(to, viewMonth(position))
  // Eine Woche über zwei Monate gehört zu dem, in dem ihr grösserer Teil liegt
  return viewAt(to, view === 'week' && to === 'month' ? addDays(dayMs, 3) : dayMs)
}

export function viewTitle(position: FindPosition): string {
  const { view, dayMs } = position
  if (view === 'day') return formatDateLong(dayMs)
  return view === 'week' ? findTitle(dayMs) : formatMonthTitle(viewMonth(position))
}

/** Ob neue Vorschläge in dieser Ansicht nach der Einstellung nur die Startzeit nennen */
export const isStartOnly = (setting: FindTimeStartOnly, view: FindTimeView): boolean =>
  setting === 'always' || setting === view
