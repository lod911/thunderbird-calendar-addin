// Die eigene Regel einer Wiederholung (K8.5): Takt, Wochentage, n-ter Wochentag und Ende. Der
// Dialog «Wiederholung» setzt sie zusammen; das Experiment übersetzt sie in Thunderbirds Regel.
import {
  formatDateLong,
  MONTHS,
  type Translate,
  WEEKDAYS_LONG,
  WEEKDAYS_SHORT,
} from '../format/format'
import { startOfDay } from '../time/days'
import type { Repeat } from './types'

export const FREQUENCIES = ['daily', 'weekly', 'monthly', 'yearly'] as const
export type Frequency = (typeof FREQUENCIES)[number]

export type RepeatEnd =
  | { kind: 'never' }
  /** Der letzte Tag, an dem die Serie stattfinden darf (Mitternacht an seinem Beginn) */
  | { kind: 'until'; untilMs: number }
  /** So viele Male findet die Serie statt, den Beginn mitgezählt */
  | { kind: 'count'; count: number }

export interface RepeatRule {
  frequency: Frequency
  /** Alle wie viele Tage, Wochen, Monate oder Jahre; 1 bis 999 */
  interval: number
  /**
   * Nur wöchentlich: die Wochentage wie bei `Date.getDay()` (0 = Sonntag). Leer: nur der
   * Wochentag des Beginns.
   */
  weekdays: number[]
  /**
   * Nur monatlich und jährlich. `null`: am Tag des Monats, den der Beginn nennt. Sonst am n-ten
   * Wochentag des Beginns (1 bis 4), `-1`: am letzten.
   */
  weekdayPosition: number | null
  end: RepeatEnd
}

export const MAX_INTERVAL = 999
export const MAX_COUNT = 999

/** Eine Regel mit dem Üblichen für alles, was `fields` nicht nennt */
export const rule = (fields: Partial<RepeatRule> = {}): RepeatRule => ({
  frequency: 'weekly',
  interval: 1,
  weekdays: [],
  weekdayPosition: null,
  end: { kind: 'never' },
  ...fields,
})

const PRESETS: Partial<Record<Repeat, [Frequency, number]>> = {
  daily: ['daily', 1],
  weekly: ['weekly', 1],
  biweekly: ['weekly', 2],
  monthly: ['monthly', 1],
  yearly: ['yearly', 1],
}

/** Die Regel einer Vorgabe wie «Alle 2 Wochen»; `null` für «Keine» und für das Unbekannte */
export function ruleOfPreset(repeat: Repeat, untilMs: number | null): RepeatRule | null {
  const preset = PRESETS[repeat]
  if (!preset) return null
  const [frequency, interval] = preset
  return rule({
    frequency,
    interval,
    end: untilMs === null ? { kind: 'never' } : { kind: 'until', untilMs },
  })
}

/** Welcher Vorgabe die Regel entspricht; `custom`, sobald sie mehr sagt als eine Vorgabe */
export function presetOf(value: RepeatRule | null, startMs: number): Repeat {
  if (!value) return 'none'
  const tidy = tidyRule(value, startMs)
  const isPlain =
    tidy.weekdays.length === 0 && tidy.weekdayPosition === null && tidy.end.kind !== 'count'
  const name = Object.keys(PRESETS).find((key) => {
    const [frequency, interval] = PRESETS[key as Repeat] ?? []
    return frequency === tidy.frequency && interval === tidy.interval
  })
  return isPlain && name ? (name as Repeat) : 'custom'
}

/**
 * Was für «monatlich» und «jährlich» zum Beginn passt: `null` (am Tag des Monats), der n-te
 * Wochentag (höchstens der vierte, weil es einen fünften nicht jeden Monat gibt) und `-1`, wenn
 * der Beginn auf den letzten dieses Wochentags im Monat fällt.
 */
export function monthlyChoices(startMs: number): (number | null)[] {
  const date = new Date(startMs)
  const nth = Math.ceil(date.getDate() / 7)
  const daysInMonth = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()
  const isLast = date.getDate() + 7 > daysInMonth
  return [null, ...(nth <= 4 ? [nth] : []), ...(isLast ? [-1] : [])]
}

const within = (value: number, max: number) =>
  Math.min(max, Math.max(1, Math.round(Number.isFinite(value) ? value : 1)))

/** Bringt die Regel in ihre eine Schreibweise und lässt weg, was zum Beginn nicht passt */
export function tidyRule(value: RepeatRule, startMs: number): RepeatRule {
  const startDay = new Date(startMs).getDay()
  const days = [...new Set([...value.weekdays, startDay])]
    .filter((day) => Number.isInteger(day) && day >= 0 && day <= 6)
    // Montag zuerst, Sonntag zuletzt
    .sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))
  const isWeekly = value.frequency === 'weekly'
  const hasPosition = value.frequency === 'monthly' || value.frequency === 'yearly'
  const choices = monthlyChoices(startMs)
  const position = (() => {
    if (!hasPosition || value.weekdayPosition === null) return null
    if (value.weekdayPosition < 0) return choices.includes(-1) ? -1 : null
    return choices.find((choice) => choice !== null && choice > 0) ?? null
  })()
  const end = ((): RepeatEnd => {
    if (value.end.kind === 'count') {
      return { kind: 'count', count: within(value.end.count, MAX_COUNT) }
    }
    if (value.end.kind === 'until') {
      const untilMs = Math.max(startOfDay(value.end.untilMs), startOfDay(startMs))
      return { kind: 'until', untilMs }
    }
    return { kind: 'never' }
  })()
  return {
    frequency: value.frequency,
    interval: within(value.interval, MAX_INTERVAL),
    weekdays: isWeekly && days.length > 1 ? days : [],
    weekdayPosition: position,
    end,
  }
}

export const sameRule = (a: RepeatRule | null, b: RepeatRule | null): boolean =>
  JSON.stringify(a) === JSON.stringify(b)

/** Der letzte Tag einer Regel mit «bis», sonst `null` */
export const untilOf = (value: RepeatRule | null): number | null =>
  value?.end.kind === 'until' ? value.end.untilMs : null

const POSITIONS: Record<number, string> = {
  1: 'repeatFirst',
  2: 'repeatSecond',
  3: 'repeatThird',
  4: 'repeatFourth',
  [-1]: 'repeatLast',
}

/** «zweiten Dienstag» oder «letzten Freitag», vom Beginn abgelesen */
export const positionLabel = (position: number, startMs: number, t: Translate): string =>
  `${t(POSITIONS[position] ?? 'repeatLast')} ${WEEKDAYS_LONG[new Date(startMs).getDay()]}`

const UNITS: Record<Frequency, [string, string]> = {
  daily: ['repeatDaily', 'repeatEveryDays'],
  weekly: ['repeatWeekly', 'repeatEveryWeeks'],
  monthly: ['repeatMonthly', 'repeatEveryMonths'],
  yearly: ['repeatYearly', 'repeatEveryYears'],
}

/** «Mo, Di und Do» */
function listed(names: string[], t: Translate): string {
  if (names.length < 2) return names.join('')
  return t('repeatListAnd', names.slice(0, -1).join(', '), names[names.length - 1] ?? '')
}

/** Die Regel in einem Satz, etwa «Alle 2 Wochen am Di und Do, bis Mi. 30. Juni 2027» */
export function describeRule(value: RepeatRule | null, startMs: number, t: Translate): string {
  if (!value) return t('repeatNone')
  const tidy = tidyRule(value, startMs)
  const [single, several] = UNITS[tidy.frequency]
  const start = new Date(startMs)
  const parts = [tidy.interval === 1 ? t(single) : t(several, tidy.interval)]
  if (tidy.frequency === 'weekly' && tidy.weekdays.length > 0) {
    parts.push(
      t(
        'repeatOnDays',
        listed(
          tidy.weekdays.map((day) => WEEKDAYS_SHORT[day] ?? ''),
          t,
        ),
      ),
    )
  }
  if (tidy.frequency === 'monthly' || tidy.frequency === 'yearly') {
    const month = MONTHS[start.getMonth()] ?? ''
    const isYearly = tidy.frequency === 'yearly'
    if (tidy.weekdayPosition === null) {
      parts.push(t(isYearly ? 'repeatOnDate' : 'repeatOnDay', start.getDate(), month))
    } else {
      const which = positionLabel(tidy.weekdayPosition, startMs, t)
      parts.push(t(isYearly ? 'repeatOnWeekdayIn' : 'repeatOnWeekday', which, month))
    }
  }
  const sentence = parts.join(' ')
  if (tidy.end.kind === 'until') {
    return t('repeatEndsUntil', sentence, formatDateLong(tidy.end.untilMs))
  }
  if (tidy.end.kind === 'count') return t('repeatEndsCount', sentence, tidy.end.count)
  return sentence
}
