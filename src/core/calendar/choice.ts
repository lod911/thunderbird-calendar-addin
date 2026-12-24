// Welche Kalender zur Wahl stehen und welche Einträge gezeigt werden.
import { isDeclined } from './busy'
import type { Calendar, Item, ItemType } from './types'

/** Die Kalender der Seitenleiste: alle, die in Thunderbird eingeschaltet sind */
export const listedCalendars = (calendars: Calendar[]): Calendar[] =>
  calendars.filter((calendar) => !calendar.isDisabled)

/** Kalender, in denen ein neuer Eintrag dieser Art landen kann */
export const writableCalendars = (calendars: Calendar[], type: ItemType = 'event'): Calendar[] =>
  listedCalendars(calendars).filter(
    (calendar) => !calendar.isReadOnly && (type === 'event' || calendar.supportsTasks),
  )

/** Der Kalender für neue Einträge: der gewählte, sonst der erste, der sich beschreiben lässt */
export function defaultCalendarId(
  calendars: Calendar[],
  wantedId: string | null,
  type: ItemType = 'event',
): string | null {
  const writable = writableCalendars(calendars, type)
  return (writable.find((calendar) => calendar.id === wantedId) ?? writable[0])?.id ?? null
}

/**
 * Die ausgeblendeten Kalender nach dem allerersten Start: Was in Thunderbirds eigenem Kalender
 * abgewählt ist, bleibt auch hier abgewählt. Danach führt der Kalender-Tab eigene Haken.
 */
export const inheritedHiddenIds = (calendars: Calendar[], hiddenIds: string[]): string[] => [
  ...new Set([
    ...hiddenIds,
    ...calendars
      .filter((calendar) => calendar.isShownInThunderbird === false)
      .map((calendar) => calendar.id),
  ]),
]

/** Ohne ausgeblendete Kalender und ohne Einladungen, die der User abgesagt hat (V151) */
export const visibleItems = (items: Item[], hiddenCalendarIds: string[]): Item[] =>
  items.filter((item) => !hiddenCalendarIds.includes(item.calendarId) && !isDeclined(item))
