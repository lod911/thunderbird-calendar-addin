// Erfundene Einträge und Kalender für die Tests.
import type { Calendar, Item } from '../../src/core/calendar/types'

let sequence = 0

/** Ein Termin am 12. Januar 2027 von 09:00 bis 10:00, sofern nichts anderes angegeben ist */
export function item(fields: Partial<Item> = {}): Item {
  sequence += 1
  return {
    id: `item-${sequence}`,
    calendarId: 'work',
    type: 'event',
    title: `Eintrag ${sequence}`,
    startMs: new Date(2027, 0, 12, 9).getTime(),
    endMs: new Date(2027, 0, 12, 10).getTime(),
    isAllDay: false,
    timezone: 'Europe/Zurich',
    isCompleted: false,
    completedMs: null,
    percentComplete: 0,
    recurrenceId: null,
    isSeries: false,
    repeat: 'none',
    repeatUntilMs: null,
    repeatRule: null,
    location: '',
    descriptionText: '',
    descriptionHtml: '',
    mail: null,
    waiting: null,
    linkId: null,
    isProvisional: false,
    reminders: [],
    attendees: [],
    isInvitation: false,
    ownStatus: null,
    isFree: false,
    isCancelled: false,
    isOrganizer: false,
    lastModifiedMs: null,
    isReadOnly: false,
    ...fields,
  }
}

export function calendar(fields: Partial<Calendar> = {}): Calendar {
  return {
    id: 'work',
    name: 'Arbeit',
    color: '#1f6feb',
    type: 'storage',
    isReadOnly: false,
    isDisabled: false,
    supportsTasks: true,
    notifiesAttendees: false,
    hasSender: true,
    isShownInThunderbird: true,
    ...fields,
  }
}
