// Was der Bereich Planen gerade zeigt, und wohin Blättern, Scrollen und Ansichtswechsel führen.
import type { TodayPlace, View } from '../settings/settings'
import { addMonths, startOfDay, startOfMonth } from '../time/days'
import { addDays, startOfWeek } from '../time/week'
import { monthWeeks } from './bars'

export interface PlanPosition {
  view: View
  /** Erster gezeigter Tag; im Monat immer ein Montag */
  firstDayMs: number
  /** Gezeigte Wochen: im Monat vier bis sechs, sonst eine */
  weekCount: number
}

/** Die Ansicht, ausgerichtet auf die Woche bzw. den Monat von `dayMs` */
export function positionAt(view: View, dayMs: number): PlanPosition {
  if (view !== 'month') return { view, firstDayMs: startOfWeek(dayMs), weekCount: 1 }
  const weeks = monthWeeks(dayMs)
  return { view, firstDayMs: weeks[0] ?? startOfWeek(dayMs), weekCount: weeks.length }
}

export type TodayPlaces = Readonly<Record<Exclude<View, 'month'>, TodayPlace>>

const IN_WEEK: TodayPlaces = { week: 'monday', dayColumns: 'monday' }
const DAYS_BEFORE = { center: 3, left: 0 } as const

/** Die Ansicht beim Öffnen und nach «Heute», in der Lage aus den Einstellungen */
export function todayPosition(view: View, nowMs: number, places: TodayPlaces): PlanPosition {
  const place = view === 'month' ? 'monday' : places[view]
  if (place === 'monday') return positionAt(view, nowMs)
  return { view, firstDayMs: addDays(startOfDay(nowMs), -DAYS_BEFORE[place]), weekCount: 1 }
}

export const rangeOf = ({ firstDayMs, weekCount }: PlanPosition) => ({
  startMs: firstDayMs,
  endMs: addDays(firstDayMs, 7 * weekCount),
})

/**
 * Der Monat, zu dem das Gezeigte gehört: im Monat der mit den meisten sichtbaren Tagen, sonst
 * der des ersten Tages. Er steht im Titel des Monats und zuoberst in der Monatsleiste.
 */
export const anchorMonth = ({ view, firstDayMs, weekCount }: PlanPosition): number =>
  startOfMonth(view === 'month' ? addDays(firstDayMs, Math.floor((weekCount * 7) / 2)) : firstDayMs)

/** «Zurück» und «Weiter»: eine Woche bzw. ein Monat; danach steht wieder ein Montag vorn */
export function stepped(position: PlanPosition, direction: number): PlanPosition {
  const { view, firstDayMs } = position
  if (view === 'month') return positionAt(view, addMonths(anchorMonth(position), direction))
  const monday = startOfWeek(firstDayMs)
  if (direction < 0 && monday !== firstDayMs) return { ...position, firstDayMs: monday }
  return { ...position, firstDayMs: startOfWeek(addDays(firstDayMs, 7 * direction)) }
}

/** Mausrad: in der Woche (mit Shift) ein Tag, im Monat eine Woche */
export const scrolled = (position: PlanPosition, direction: number): PlanPosition => ({
  ...position,
  firstDayMs: addDays(position.firstDayMs, position.view === 'month' ? 7 * direction : direction),
})

/** Pfeile der Monatsleiste: ein Monat; in der Woche landet man in dessen erster ganzer Woche */
export function miniStepped(position: PlanPosition, direction: number): PlanPosition {
  const target = addMonths(anchorMonth(position), direction)
  if (position.view === 'month') return positionAt('month', target)
  const monday = startOfWeek(target)
  return { ...position, firstDayMs: monday < target ? addDays(monday, 7) : monday }
}

export function switched(
  position: PlanPosition,
  view: View,
  nowMs: number,
  places: TodayPlaces = IN_WEEK,
): PlanPosition {
  if (view === position.view) return position
  if (view !== 'month' && position.view !== 'month') {
    // Wer nicht geblättert hat, sieht auch in der anderen Ansicht deren eigene Lage von heute
    const isAtToday = position.firstDayMs === todayPosition(position.view, nowMs, places).firstDayMs
    return isAtToday ? todayPosition(view, nowMs, places) : { ...position, view }
  }
  if (position.view !== 'month') return positionAt(view, addDays(position.firstDayMs, 3))
  // Vom Monat in die Woche von heute, wenn heute zu sehen ist; sonst in die erste des Monats
  const { startMs, endMs } = rangeOf(position)
  return nowMs >= startMs && nowMs < endMs
    ? todayPosition(view, nowMs, places)
    : positionAt(view, anchorMonth(position))
}
