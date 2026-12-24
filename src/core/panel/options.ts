// Was die Auswahllisten des seitlichen Feldes anbieten und wie sie es beschriften.
import { type Calendar, REPEATS, type Repeat } from '../calendar/types'
import type { Translate } from '../format/format'
import { REMINDER_MINUTES } from '../settings/settings'

const CALENDAR_KINDS: Record<string, string> = {
  storage: 'calendarKindStorage',
  caldav: 'calendarKindCaldav',
  ics: 'calendarKindIcs',
}

/** «Name (Art)»: Zwei Kalender mit gleichem Namen bleiben unterscheidbar */
export function calendarLabel({ name, type }: Calendar, t: Translate): string {
  const key = CALENDAR_KINDS[type]
  return `${name} (${key ? t(key) : type})`
}

const withCurrent = (usual: readonly number[], current: number | null): number[] =>
  [...new Set(current === null ? usual : [...usual, current])].sort((a, b) => a - b)

/** Vorläufe der Erinnerung in Minuten; was am Eintrag steht, bleibt wählbar */
export const reminderChoices = (current: number | null): number[] =>
  withCurrent(REMINDER_MINUTES, current)

const HOUR = 60
const DAY = 1440

export function reminderLabel(minutes: number, t: Translate): string {
  if (minutes === 0) return t('reminderAtTime')
  if (minutes < 0) return t('reminderMinutesAfter', -minutes)
  if (minutes % DAY === 0) {
    return minutes === DAY ? t('reminderDay') : t('reminderDays', minutes / DAY)
  }
  if (minutes % HOUR === 0) {
    return minutes === HOUR ? t('reminderHour') : t('reminderHours', minutes / HOUR)
  }
  return t('reminderMinutes', minutes)
}

const ESTIMATES = [15, 30, 45, 60, 90, 120]

/** Dauern einer Aufgabe in Minuten */
export const estimateChoices = (current: number): number[] => withCurrent(ESTIMATES, current)

/** «Eigene Regel» lässt sich nicht wählen, nur behalten */
export const repeatChoices = (current: Repeat): Repeat[] =>
  current === 'custom' ? [...REPEATS, 'custom'] : [...REPEATS]

export const repeatLabel = (repeat: Repeat, t: Translate): string =>
  t(`repeat${repeat.charAt(0).toUpperCase()}${repeat.slice(1)}`)
