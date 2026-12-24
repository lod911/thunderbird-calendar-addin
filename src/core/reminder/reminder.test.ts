// K4.3: die Erinnerung (V40, V77, V139) und ihre Knöpfe (V126).
import { describe, expect, it } from 'vitest'
import { calendar, item } from '../../../tests/support/items'
import { t } from '../../../tests/support/texts'
import type { DraftContext } from '../panel/draft'
import { DEFAULT_SETTINGS } from '../settings/settings'
import {
  canComplete,
  isReminderRequest,
  openArea,
  REMINDER_QUERY,
  reminderShifts,
} from './reminder'

const at = (day: number, hour = 0, minute = 0) => new Date(2027, 0, day, hour, minute).getTime()
// Dienstag, 12. Januar 2027
const nowMs = at(12, 9, 40)
const context = (settings: Partial<DraftContext['settings']> = {}): DraftContext => ({
  settings: { ...DEFAULT_SETTINGS, ...settings },
  calendars: [calendar()],
  nowMs,
})
const meeting = (fields = {}) =>
  item({ id: 'sitzung', title: 'Sitzung', startMs: at(12, 10), endMs: at(12, 11), ...fields })
const chore = (fields = {}) =>
  item({ id: 'belege', type: 'task', startMs: at(12, 10), endMs: at(12, 10, 30), ...fields })

describe('Knöpfe der Erinnerung', () => {
  it('bietet die drei Verschiebe-Knöpfe mit der Zeit aus «Neue Aufgabe beginnt» (V126)', () => {
    expect(reminderShifts(chore(), context(), t)).toEqual([
      { key: 'next', label: 'Nächster Tag, 08:00' },
      { key: 'three', label: 'In 3 Tagen, 08:00' },
      { key: 'week', label: 'Nächste Woche, 08:00' },
    ])
    expect(reminderShifts(meeting(), context({ newTaskStart: 7 * 60 }), t)[0]).toEqual({
      key: 'next',
      label: 'Nächster Tag, 07:00',
    })
  })

  it('nennt bei Ganztägigem keine Uhrzeit', () => {
    const fair = meeting({ startMs: at(12), endMs: at(13), isAllDay: true })

    expect(reminderShifts(fair, context(), t).map((shift) => shift.label)).toEqual([
      'Nächster Tag',
      'In 3 Tagen',
      'Nächste Woche',
    ])
  })

  it('bietet in einem Kalender nur zum Lesen kein Verschieben und kein Erledigen', () => {
    expect(reminderShifts(chore({ isReadOnly: true }), context(), t)).toEqual([])
    expect(canComplete(chore({ isReadOnly: true }))).toBe(false)
  })

  it('«Erledigt» gibt es nur bei einer offenen Aufgabe', () => {
    expect(canComplete(chore())).toBe(true)
    expect(canComplete(chore({ isCompleted: true }))).toBe(false)
    expect(canComplete(meeting())).toBe(false)
  })
})

describe('«Öffnen» (V139)', () => {
  it('zeigt Heutiges und Überfälliges im Bereich Heute', () => {
    expect(openArea(meeting(), nowMs)).toBe('today')
    expect(openArea(chore({ startMs: at(8, 10), endMs: at(8, 10, 30) }), nowMs)).toBe('today')
    expect(openArea(meeting({ startMs: at(12, 23, 30), endMs: at(13, 0, 30) }), nowMs)).toBe(
      'today',
    )
  })

  it('zeigt Späteres (Vorlauf «1 Tag vorher») im Bereich Planen', () => {
    expect(openArea(meeting({ startMs: at(13, 10), endMs: at(13, 11) }), nowMs)).toBe('plan')
  })

  it('zeigt eine Aufgabe ohne Datum im Bereich Heute', () => {
    expect(openArea(chore({ startMs: null, endMs: null }), nowMs)).toBe('today')
  })
})

describe('Adresse des Fensters', () => {
  it('erkennt das Fenster der Erinnerungen an seiner Adresse', () => {
    expect(isReminderRequest(REMINDER_QUERY)).toBe(true)
    expect(isReminderRequest('')).toBe(false)
    expect(isReminderRequest('?mail=3&type=task')).toBe(false)
  })
})
