import { formatNumber, type ParsedNumber, parseDate, parseNumber } from './values'

export const CALCULATIONS = ['sum', 'average', 'count', 'median', 'min', 'max'] as const
export type Calculation = (typeof CALCULATIONS)[number]

export interface SelectionStats {
  /** Nicht leere Zellen */
  count: number
  /** Zellen mit einer Zahl */
  numbers: number
  sum: string
  average: string
  min: string
  max: string
}

export interface CalculationResult {
  value: number
  /** Schreibweise passend zu den Eingaben */
  like: Partial<ParsedNumber>
}

/** Rechnet mit allen Werten, die eine Zahl sind; null, wenn es keine gibt. */
export function calculate(kind: Calculation, values: readonly string[]): string | null {
  const result = calculateValue(kind, values)
  return result && formatNumber(result.value, result.like)
}

export function calculateValue(
  kind: Calculation,
  values: readonly string[],
): CalculationResult | null {
  if (kind === 'count') return { value: values.filter((value) => value.trim()).length, like: {} }
  const parsed = values.map(parseNumber).filter((entry) => entry !== null)
  const [first] = parsed
  if (!first) return null
  const numbers = parsed.map(({ value }) => value).sort((a, b) => a - b)
  const decimals = Math.max(...parsed.map((entry) => entry.decimals))
  const like = commonStyle(parsed, first)
  const sum = numbers.reduce((total, value) => total + value, 0)
  const middle = numbers.length / 2
  const results: Record<Exclude<Calculation, 'count'>, number> = {
    sum,
    average: sum / numbers.length,
    median: Number.isInteger(middle)
      ? ((numbers[middle - 1] ?? 0) + (numbers[middle] ?? 0)) / 2
      : (numbers[Math.floor(middle)] ?? 0),
    min: numbers[0] ?? 0,
    max: numbers.at(-1) ?? 0,
  }
  const value = results[kind]
  // Mittelwerte brauchen oft eine Stelle mehr als die Eingaben
  const needed = kind === 'average' || kind === 'median' ? Math.max(decimals, 2) : decimals
  const exact = Number(value.toFixed(decimals)) === Number(value.toFixed(6))
  return { value, like: { ...like, decimals: exact ? decimals : needed } }
}

/** Einheit nur, wenn alle dieselbe haben; Tausenderzeichen, sobald eines vorkommt. */
function commonStyle(parsed: readonly ParsedNumber[], first: ParsedNumber): Partial<ParsedNumber> {
  const same = (key: 'prefix' | 'suffix') =>
    parsed.every((entry) => entry[key] === first[key]) ? first[key] : ''
  const withDecimal = parsed.find(({ decimals }) => decimals > 0) ?? first
  return {
    prefix: same('prefix'),
    suffix: same('suffix'),
    group: parsed.find(({ group }) => group)?.group ?? '',
    decimal: withDecimal.decimal,
  }
}

export function selectionStats(values: readonly string[]): SelectionStats | null {
  const numbers = values.filter((value) => parseNumber(value))
  const count = values.filter((value) => value.trim()).length
  if (count === 0) return null
  const result = (kind: Calculation) => calculate(kind, numbers) ?? ''
  return {
    count,
    numbers: numbers.length,
    sum: numbers.length > 0 ? result('sum') : '',
    average: numbers.length > 0 ? result('average') : '',
    min: numbers.length > 0 ? result('min') : '',
    max: numbers.length > 0 ? result('max') : '',
  }
}

/** Reihenfolge der Zeilen nach einer Spalte; leere Werte immer am Schluss. */
export function sortOrder(values: readonly string[], descending: boolean): number[] {
  const filled = values.filter((value) => value.trim())
  const allNumbers = filled.every((value) => parseNumber(value))
  const allDates = filled.every((value) => parseDate(value))
  const collator = new Intl.Collator('de-CH', { numeric: true, sensitivity: 'base' })
  const compare = (a: string, b: string): number => {
    if (allDates) return (parseDate(a)?.getTime() ?? 0) - (parseDate(b)?.getTime() ?? 0)
    if (allNumbers) return (parseNumber(a)?.value ?? 0) - (parseNumber(b)?.value ?? 0)
    return collator.compare(a.trim(), b.trim())
  }
  return values
    .map((value, index) => ({ value, index }))
    .sort((a, b) => {
      const emptyA = !a.value.trim()
      const emptyB = !b.value.trim()
      if (emptyA !== emptyB) return emptyA ? 1 : -1
      const order = emptyA ? 0 : compare(a.value, b.value)
      return (descending ? -order : order) || a.index - b.index
    })
    .map(({ index }) => index)
}
