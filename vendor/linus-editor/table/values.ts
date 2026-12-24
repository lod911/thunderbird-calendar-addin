/** Zellinhalte als Zahl oder Datum verstehen und im gleichen Stil wieder schreiben. */

export interface ParsedNumber {
  value: number
  decimals: number
  /** Schreibweise, damit ein Ergebnis gleich aussieht wie die Eingaben */
  group: string
  decimal: string
  prefix: string
  suffix: string
}

const CURRENCY = 'CHF|EUR|USD|GBP|Fr\\.?|€|\\$|£'
// Vor der Zahl nur Währungen, sonst wäre «Raum 12» eine Zahl
const NUMBER = new RegExp(
  `^((?:${CURRENCY})\\s?)?([+\\-−–]?)\\s?(\\d(?:[\\d'’.,\\s]*\\d)?)([.,][-–—]?)?` +
    `(\\s?(?:${CURRENCY}|%|‰|°C?|[a-zA-Zäöüµ²³/]{1,6}))?$`,
)

export function parseNumber(text: string): ParsedNumber | null {
  const match = NUMBER.exec(text.replaceAll('\u00a0', ' ').trim())
  if (!match) return null
  const [, prefix = '', sign = '', digits = '', , suffix = ''] = match
  // Zwei Punkte: Datum oder Version, keine Zahl
  if (/^\d{1,2}\.\d{1,2}\.\d{2,4}$/.test(digits)) return null

  const last = Math.max(digits.lastIndexOf('.'), digits.lastIndexOf(','))
  const separator = last === -1 ? '' : (digits[last] ?? '')
  const tail = digits.slice(last + 1)
  const count = digits.split(separator).length - 1
  const other = separator === '.' ? ',' : '.'
  // «1.234» ohne anderes Zeichen ist mehrdeutig: drei Stellen gelten nur nach einem Komma
  // oder bei mehrfachem Trennzeichen als Tausendergruppe
  const isDecimal =
    separator !== '' &&
    count === 1 &&
    !(tail.length === 3 && separator === ',' && !digits.includes(other))
  const integer = isDecimal ? digits.slice(0, last) : digits
  const group = /['’.,\s\u00a0\u202f]/.exec(integer)?.[0] ?? ''
  if (
    group &&
    !new RegExp(`^\\d{1,3}(?:[${group === '.' ? '\\.' : group}]\\d{3})+$`).test(integer)
  ) {
    return null
  }
  const value = Number(`${integer.replace(/\D/g, '')}.${isDecimal ? tail : '0'}`)
  if (!Number.isFinite(value)) return null
  return {
    value: /[-−–]/.test(sign) ? -value : value,
    decimals: isDecimal ? tail.length : 0,
    group,
    decimal: isDecimal ? separator : group === '.' ? ',' : '.',
    prefix,
    suffix,
  }
}

export function formatNumber(value: number, like: Partial<ParsedNumber> = {}): string {
  const { decimals = 0, group = '', decimal = '.', prefix = '', suffix = '' } = like
  // Binäre Ungenauigkeit ausgleichen: 1.005 wird kaufmännisch zu 1.01
  const digits = (Math.abs(value) * (1 + Number.EPSILON)).toFixed(decimals)
  const [integer = '0', fraction] = digits.split('.')
  const grouped = integer.replace(/\B(?=(\d{3})+$)/g, group)
  const isNegative = value < 0 && Number(digits) !== 0
  return `${prefix}${isNegative ? '-' : ''}${grouped}${fraction ? decimal + fraction : ''}${suffix}`
}

/** Schreibweise einer Zahl; `scale` rechnet den Wert vorher um (Prozent: 100). */
export interface NumberStyle {
  decimals: number
  group: string
  decimal: string
  prefix: string
  suffix: string
  scale?: number
}

export const writeNumber = (value: number, style: NumberStyle): string =>
  formatNumber(value * (style.scale ?? 1), style)

const MONTHS = [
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
]

/** Tag als UTC, damit Sommerzeit beim Rechnen keine Rolle spielt. */
export function parseDate(text: string): Date | null {
  const trimmed = text.replaceAll('\u00a0', ' ').trim()
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(trimmed)
  if (iso) return createDate(Number(iso[1]), Number(iso[2]), Number(iso[3]))
  const local = /^(\d{1,2})[./](\d{1,2})[./](\d{4}|\d{2})$/.exec(trimmed)
  if (local) return createDate(fullYear(local[3] ?? ''), Number(local[2]), Number(local[1]))
  const named = /^(\d{1,2})\.?\s([A-Za-zä]{3,9})\.?\s(\d{4}|\d{2})$/.exec(trimmed)
  if (!named) return null
  const name = (named[2] ?? '').toLowerCase()
  const month = MONTHS.findIndex((entry) => entry.toLowerCase().startsWith(name.slice(0, 3)))
  return month === -1 ? null : createDate(fullYear(named[3] ?? ''), month + 1, Number(named[1]))
}

const fullYear = (text: string) => (text.length === 2 ? 2000 + Number(text) : Number(text))

function createDate(year: number, month: number, day: number): Date | null {
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date : null
}

/** Datumsformat des Projekts: dd.mm.yyyy */
export function formatDate(date: Date): string {
  const two = (value: number) => String(value).padStart(2, '0')
  return `${two(date.getUTCDate())}.${two(date.getUTCMonth() + 1)}.${date.getUTCFullYear()}`
}

/** Ausgeschrieben: 19. Dezember 2026 */
export const formatLongDate = (date: Date): string =>
  `${date.getUTCDate()}. ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`

export type ColumnType = 'number' | 'date' | 'text'

/** Spaltentyp aus den Werten; leere Zellen und Striche zählen nicht. */
export function detectColumnType(values: readonly string[]): ColumnType {
  const filled = values.map((value) => value.trim()).filter((value) => !/^[-–—]?$/.test(value))
  if (filled.length === 0) return 'text'
  if (filled.every((value) => parseDate(value))) return 'date'
  return filled.every((value) => parseNumber(value)) ? 'number' : 'text'
}
