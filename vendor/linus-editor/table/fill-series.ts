import { formatDate, formatNumber, parseDate, parseNumber } from './values'

const DAY_MS = 24 * 60 * 60 * 1000

/** Reihen, die sich wiederholen; gross/klein folgt dem ersten Wert */
const CYCLES: readonly (readonly string[])[] = [
  ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'],
  ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'],
  ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'],
  [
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
  ],
  ['Q1', 'Q2', 'Q3', 'Q4'],
]

/**
 * Setzt ein Muster fort wie Excel: Zahlen, Datum, Wochentage, Monate, «Punkt 1».
 * Ohne erkennbares Muster werden die Werte wiederholt. `backward` füllt nach oben/links.
 */
export function fillSeries(source: readonly string[], count: number, backward = false): string[] {
  if (source.length === 0) return Array.from({ length: count }, () => '')
  const values = backward ? [...source].reverse() : source
  const next =
    dateSeries(values, backward) ??
    cycleSeries(values, backward) ??
    numberSeries(values) ??
    textWithNumberSeries(values, backward) ??
    ((index: number) => values[index % values.length] ?? '')
  return Array.from({ length: count }, (_, index) => next(index))
}

type Series = ((index: number) => string) | null

function constantStep(numbers: readonly number[]): number | null {
  const step = (numbers[1] ?? 0) - (numbers[0] ?? 0)
  const isConstant = numbers.every(
    (value, i) => i === 0 || Math.abs(value - (numbers[i - 1] ?? 0) - step) < 1e-9,
  )
  return isConstant ? step : null
}

function numberSeries(values: readonly string[]): Series {
  const parsed = values.map(parseNumber)
  const last = parsed.at(-1)
  // Eine einzelne Zahl wird wie in Excel kopiert, erst zwei ergeben eine Reihe
  if (!last || values.length < 2 || parsed.some((entry) => !entry)) return null
  const step = constantStep(parsed.map((entry) => entry?.value ?? 0))
  if (step === null) return null
  const decimals = Math.max(...parsed.map((entry) => entry?.decimals ?? 0))
  return (index) => formatNumber(last.value + step * (index + 1), { ...last, decimals })
}

function dateSeries(values: readonly string[], backward: boolean): Series {
  const dates = values.map(parseDate)
  const last = dates.at(-1)
  if (!last || dates.some((date) => !date)) return null
  const [first, second] = dates
  if (!first) return null
  const iso = /^\d{4}-/.test(values[0]?.trim() ?? '')
  const write = (date: Date) => (iso ? date.toISOString().slice(0, 10) : formatDate(date))
  const months = second ? monthsBetween(first, second) : 0
  const sameDay = dates.every((date) => date?.getUTCDate() === first.getUTCDate())
  if (
    second &&
    sameDay &&
    months !== 0 &&
    dates.every(
      (date, i) => i === 0 || monthsBetween(dates[i - 1] as Date, date as Date) === months,
    )
  ) {
    return (index) => write(addMonths(last, months * (index + 1)))
  }
  const step = second
    ? constantStep(dates.map((date) => Math.round((date as Date).getTime() / DAY_MS)))
    : backward
      ? -1
      : 1
  if (step === null) return null
  return (index) => write(new Date(last.getTime() + step * (index + 1) * DAY_MS))
}

const monthsBetween = (a: Date, b: Date) =>
  (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth()

function addMonths(date: Date, months: number): Date {
  const first = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1))
  const days = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate()
  first.setUTCDate(Math.min(date.getUTCDate(), days))
  return first
}

function cycleSeries(values: readonly string[], backward: boolean): Series {
  for (const cycle of CYCLES) {
    const indexes = values.map((value) =>
      cycle.findIndex((entry) => entry.toLowerCase() === value.trim().toLowerCase()),
    )
    if (indexes.includes(-1)) continue
    const size = cycle.length
    const [first = 0, second] = indexes
    const step = second === undefined ? (backward ? -1 : 1) : second - first
    const isRegular = indexes.every(
      (index, i) => i === 0 || (index - (indexes[i - 1] ?? 0) - step) % size === 0,
    )
    if (!isRegular) continue
    const last = indexes.at(-1) ?? 0
    return (index) =>
      matchCase(cycle[(((last + step * (index + 1)) % size) + size) % size] ?? '', values[0] ?? '')
  }
  return null
}

function matchCase(text: string, like: string): string {
  const sample = like.trim()
  if (sample === sample.toLowerCase()) return text.toLowerCase()
  return sample.length > 1 && sample === sample.toUpperCase() ? text.toUpperCase() : text
}

/** «Punkt 1», «Woche 07», «A-3»: Die letzte Zahl zählt weiter. */
function textWithNumberSeries(values: readonly string[], backward: boolean): Series {
  const parsed = values.map((value) => /^(.*\D)(\d+)(\D*)$/s.exec(value.trim()))
  const last = parsed.at(-1)
  if (!last || parsed.some((match) => match?.[1] !== last[1] || match?.[3] !== last[3])) return null
  const step =
    values.length === 1
      ? backward
        ? -1
        : 1
      : constantStep(parsed.map((match) => Number(match?.[2])))
  if (step === null) return null
  const digits = last[2] ?? ''
  const width = digits.startsWith('0') ? digits.length : 0
  return (index) => {
    const value = Number(digits) + step * (index + 1)
    const text = String(Math.abs(value)).padStart(width, '0')
    return `${last[1]}${value < 0 ? '-' : ''}${text}${last[3]}`
  }
}
