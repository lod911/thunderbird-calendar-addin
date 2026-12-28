// Datum und Zeit, wie die Oberfläche sie schreibt: «Mo. 28. Dezember 2027», «08:00».
// Die Namen stehen an einer Stelle, damit eine zweite Sprache nur sie ersetzen muss.
import type { Item } from '../calendar/types'
import { isoWeek, isSameDay } from '../time/days'
import { addDays } from '../time/week'

export const WEEKDAYS_SHORT = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'] as const
export const WEEKDAYS_LONG = [
  'Sonntag',
  'Montag',
  'Dienstag',
  'Mittwoch',
  'Donnerstag',
  'Freitag',
  'Samstag',
] as const
export const MONTHS = [
  'Januar',
  'Februar',
  'März',
  'April',
  'Mai',
  'Juni',
  'Juli',
  'August',
  'September',
  'Oktober',
  'November',
  'Dezember',
] as const

const pad = (value: number) => String(value).padStart(2, '0')

export const weekdayShort = (ms: number): string => WEEKDAYS_SHORT[new Date(ms).getDay()] ?? ''
export const weekdayLong = (ms: number): string => WEEKDAYS_LONG[new Date(ms).getDay()] ?? ''
export const monthName = (ms: number): string => MONTHS[new Date(ms).getMonth()] ?? ''

export const formatMinutes = (minutes: number): string =>
  `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`

export function formatTime(ms: number): string {
  const date = new Date(ms)
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function formatDateShort(ms: number): string {
  return `${weekdayShort(ms)}. ${new Date(ms).getDate()}. ${monthName(ms)}`
}

export function formatDateLong(ms: number): string {
  return `${formatDateShort(ms)} ${new Date(ms).getFullYear()}`
}

/** «13.01.2027»: für Spalten einer Tabelle, in denen die Daten untereinander stehen */
export function formatDayNumeric(ms: number): string {
  const date = new Date(ms)
  return `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()}`
}

/** «Mi. 13.01.2027» */
export const formatDateNumeric = (ms: number): string =>
  `${weekdayShort(ms)}. ${formatDayNumeric(ms)}`

export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} Min`
  const rest = minutes % 60
  return `${Math.floor(minutes / 60)} h${rest ? ` ${rest}` : ''}`
}

export function formatMonthTitle(ms: number): string {
  return `${monthName(ms)} ${new Date(ms).getFullYear()}`
}

/** «KW 2»; beginnen die sieben Tage nicht am Montag, berühren sie zwei Wochen: «KW 1/2» */
export function weekLabel(firstDayMs: number): string {
  const weeks = new Set([isoWeek(firstDayMs), isoWeek(addDays(firstDayMs, 6))])
  return `KW ${[...weeks].join('/')}`
}

export function formatWeekTitle(weekStartMs: number): string {
  const [first, last] = [new Date(weekStartMs), new Date(addDays(weekStartMs, 6))]
  const firstMonth = first.getMonth() === last.getMonth() ? '' : ` ${monthName(weekStartMs)}`
  return `${first.getDate()}.${firstMonth} – ${last.getDate()}. ${monthName(last.getTime())} ${last.getFullYear()} · ${weekLabel(weekStartMs)}`
}

// Kurzformen für die schmale Kopfzeile (V131)
const MONTHS_SHORT = [
  'Jan.',
  'Feb.',
  'März',
  'Apr.',
  'Mai',
  'Juni',
  'Juli',
  'Aug.',
  'Sept.',
  'Okt.',
  'Nov.',
  'Dez.',
] as const
/** «29. Januar 2026» */
export const formatDayFull = (ms: number): string =>
  `${new Date(ms).getDate()}. ${formatMonthTitle(ms)}`

/** «Dienstag, 29. Januar 2026» */
export const formatDayWithWeekday = (ms: number): string =>
  `${weekdayLong(ms)}, ${formatDayFull(ms)}`

/** «29.» und «Jan.»: getrennt, weil der Monat in der schmalsten Spalte wegfällt */
export function formatDayAndMonthShort(ms: number): [day: string, month: string] {
  const date = new Date(ms)
  return [`${date.getDate()}.`, MONTHS_SHORT[date.getMonth()] ?? '']
}

const numeric = (date: Date) => `${date.getDate()}.${date.getMonth() + 1}.`

export function formatMonthTitleShort(ms: number): string {
  const date = new Date(ms)
  return `${MONTHS_SHORT[date.getMonth()] ?? ''} ${date.getFullYear()}`
}

export function formatWeekTitleShort(weekStartMs: number): string {
  const [first, last] = [new Date(weekStartMs), new Date(addDays(weekStartMs, 6))]
  const start = first.getMonth() === last.getMonth() ? `${first.getDate()}.` : numeric(first)
  return `${start}–${numeric(last)}${last.getFullYear()} · ${weekLabel(weekStartMs)}`
}

export function formatDayTitleShort(ms: number): string {
  const date = new Date(ms)
  return `${weekdayShort(ms)}. ${numeric(date)}${date.getFullYear()}`
}

/**
 * Holt einen Satz der Oberfläche aus `_locales`. Die Logik setzt Sätze zusammen, kennt ihren
 * Wortlaut aber nicht; hier stehen nur Namen von Tagen und Monaten und die Einheiten.
 */
export type Translate = (key: string, ...values: (string | number)[]) => string

/** Wann ein Eintrag stattfindet, in einer Zeile */
export function describeWhen(
  item: Item,
  t: Translate,
  { withYear = false }: { withYear?: boolean } = {},
): string {
  const { startMs, endMs } = item
  if (startMs === null || endMs === null) return t('whenUnscheduled')
  const day = withYear ? formatDateLong : formatDateShort
  if (item.isAllDay) {
    const lastDay = Math.max(startMs, endMs - 1)
    return isSameDay(startMs, lastDay) ? day(startMs) : `${day(startMs)} – ${day(lastDay)}`
  }
  const start = `${day(startMs)}, ${formatTime(startMs)}`
  if (item.type === 'task') return start
  if (isSameDay(startMs, endMs)) return `${start}–${formatTime(endMs)}`
  return `${start} – ${day(endMs)}, ${formatTime(endMs)}`
}
