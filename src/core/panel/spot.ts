// Eine freie Stelle im Bereich Planen, auf die mit der rechten Maustaste geklickt wurde: Dort
// beginnt der neue Eintrag.
import type { ItemType } from '../calendar/types'
import { formatDateShort, formatMinutes, type Translate } from '../format/format'
import { atMinutes, MINUTE_MS, MINUTES_PER_DAY } from '../time/days'
import { addDays } from '../time/week'
import { type DraftContext, EVENT_MINUTES, standardTimes, TASK_MINUTES, type Times } from './draft'

export type Spot =
  /** Im Zeitraster der Woche */
  | { kind: 'time'; dayMs: number; minute: number }
  /** In der Zeile «ganztägig» der Woche */
  | { kind: 'allDay'; dayMs: number }
  /** Ein Tag ohne Uhrzeit: Tagesspalten, Monat, Kopf der Woche */
  | { kind: 'day'; dayMs: number }

const STEP_MINUTES = 30

/** Der Beginn der halben Stunde, in die geklickt wurde */
export const spotMinute = (minute: number): number =>
  Math.min(
    MINUTES_PER_DAY - STEP_MINUTES,
    Math.max(0, Math.floor(minute / STEP_MINUTES) * STEP_MINUTES),
  )

export function spotTimes(type: ItemType, spot: Spot, context: DraftContext): Times {
  const minutes = type === 'task' ? TASK_MINUTES : EVENT_MINUTES
  if (spot.kind === 'allDay') {
    return { isAllDay: true, startMs: spot.dayMs, endMs: addDays(spot.dayMs, 1) }
  }
  if (spot.kind === 'day') return standardTimes(type, spot.dayMs, context, minutes)
  const startMs = atMinutes(spot.dayMs, spot.minute)
  return { isAllDay: false, startMs, endMs: startMs + minutes * MINUTE_MS }
}

/** «Mi. 13. Januar, 10:30», «Mi. 13. Januar, ganztägig» oder nur der Tag */
export function spotLabel(spot: Spot, t: Translate): string {
  const day = formatDateShort(spot.dayMs)
  if (spot.kind === 'time') return `${day}, ${formatMinutes(spot.minute)}`
  return spot.kind === 'allDay' ? `${day}, ${t('allDay')}` : day
}
