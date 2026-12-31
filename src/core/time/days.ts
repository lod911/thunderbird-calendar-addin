// Rechnen mit Kalendertagen in der Zeitzone des Users. Ein Tag hat bei der Zeitumstellung
// nicht 24 Stunden; darum läuft alles über `Date` und nie über feste Millisekunden.

export const MINUTE_MS = 60_000
export const HOUR_MS = 3_600_000
export const DAY_MS = 86_400_000
export const MINUTES_PER_DAY = 1440

export function startOfDay(ms: number): number {
  const day = new Date(ms)
  day.setHours(0, 0, 0, 0)
  return day.getTime()
}

export const isSameDay = (a: number, b: number): boolean => startOfDay(a) === startOfDay(b)

/** Kalendertage von `from` bis `to`; negativ, wenn `to` früher liegt */
export const dayDiff = (to: number, from: number): number =>
  Math.round((startOfDay(to) - startOfDay(from)) / DAY_MS)

export function minutesOfDay(ms: number): number {
  const date = new Date(ms)
  return date.getHours() * 60 + date.getMinutes()
}

/** Der Tag von `ms` mit der Uhrzeit `minutes` seit Mitternacht */
export function atMinutes(ms: number, minutes: number): number {
  const day = new Date(ms)
  day.setHours(0, minutes, 0, 0)
  return day.getTime()
}

const zoneOffsetMs = (ms: number) => new Date(ms).getTimezoneOffset() * MINUTE_MS

/** Dauer nach der Uhr: Von 22 bis 6 Uhr sind es immer acht Stunden, auch bei der Zeitumstellung */
export function clockLength(startMs: number, endMs: number): number {
  const length = endMs - startMs - (zoneOffsetMs(endMs) - zoneOffsetMs(startMs))
  // In der doppelten Stunde im Herbst kann die Uhr beim Ende weniger zeigen als beim Beginn
  return length > 0 ? length : endMs - startMs
}

/** Das Ende nach einer Dauer, die nach der Uhr gerechnet ist */
export function addClock(startMs: number, length: number): number {
  const end = new Date(startMs)
  end.setMilliseconds(end.getMilliseconds() + length)
  return length > 0 && end.getTime() <= startMs ? startMs + length : end.getTime()
}

export function startOfMonth(ms: number): number {
  const day = new Date(ms)
  return new Date(day.getFullYear(), day.getMonth(), 1).getTime()
}

/** Der Erste des Monats, der `months` Monate entfernt liegt */
export function addMonths(ms: number, months: number): number {
  const day = new Date(ms)
  return new Date(day.getFullYear(), day.getMonth() + months, 1).getTime()
}

const pad = (value: number) => String(value).padStart(2, '0')

/** Der Tag als `2027-01-05`, in der Zeitzone des Users */
export function isoDate(ms: number): string {
  const day = new Date(ms)
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`
}

export function parseIsoDate(text: string): number {
  const [year = 0, month = 1, day = 1] = text.split('-').map(Number)
  return new Date(year, month - 1, day).getTime()
}

/** Kalenderwoche nach ISO 8601: Die Woche mit dem ersten Donnerstag des Jahres ist die erste */
export function isoWeek(ms: number): number {
  const thursday = new Date(startOfDay(ms))
  thursday.setDate(thursday.getDate() + 3 - ((thursday.getDay() + 6) % 7))
  const firstThursday = new Date(thursday.getFullYear(), 0, 4)
  firstThursday.setDate(firstThursday.getDate() + 3 - ((firstThursday.getDay() + 6) % 7))
  return 1 + Math.round((thursday.getTime() - firstThursday.getTime()) / (7 * DAY_MS))
}
