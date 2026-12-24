// Welche Kalender zur Wahl stehen und welche Einträge gezeigt werden.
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

export const visibleItems = (items: Item[], hiddenCalendarIds: string[]): Item[] =>
  hiddenCalendarIds.length === 0
    ? items
    : items.filter((item) => !hiddenCalendarIds.includes(item.calendarId))
