// Die drei Verschiebe-Knöpfe: «Nächster Tag», «In 3 Tagen», «Nächste Woche» (E20).
import { formatMinutes, type Translate } from '../format/format'
import { startOfDay } from '../time/days'
import { addDays, startOfWeek } from '../time/week'

export const SHIFT_KEYS = ['next', 'three', 'week'] as const
export type ShiftKey = (typeof SHIFT_KEYS)[number]

const LABELS: Record<ShiftKey, string> = {
  next: 'shiftNext',
  three: 'shiftThree',
  week: 'shiftWeek',
}

/**
 * Der Tag, auf den der Knopf führt. Gerechnet wird ab dem Tag des Eintrags, damit zweimal
 * «Nächster Tag» zwei Tage weiterführt. Ohne Tag oder bei einem Tag in der Vergangenheit zählt
 * heute, sonst bliebe ein überfälliger Eintrag überfällig.
 */
export function shiftDay(key: ShiftKey, dayMs: number | null, nowMs: number): number {
  const today = startOfDay(nowMs)
  const base = dayMs !== null && startOfDay(dayMs) > today ? startOfDay(dayMs) : today
  if (key === 'week') return addDays(startOfWeek(base), 7)
  return addDays(base, key === 'next' ? 1 : 3)
}

/** Beschriftung ohne Datum; `minute` hängt die Uhrzeit an, auf die der Knopf setzt */
export const shiftLabel = (key: ShiftKey, minute: number | null, t: Translate): string =>
  minute === null ? t(LABELS[key]) : `${t(LABELS[key])}, ${formatMinutes(minute)}`
