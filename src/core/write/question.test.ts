import { describe, expect, it } from 'vitest'
import { calendar, item } from '../../../tests/support/items'
import type { Attendee } from '../calendar/types'
import { questionFor, undoChanges, wasNotified, writeOptions } from './question'

const guests: Attendee[] = [
  { name: 'Anna Muster', email: 'anna@example.org', status: 'pending' },
  { name: 'Beat Beispiel', email: 'beat@example.org', status: 'accepted' },
]
const local = calendar({ name: 'Arbeit' })
const server = calendar({ name: 'Firma', notifiesAttendees: true })
const plain = item({ title: 'Sitzung' })
const organized = item({ title: 'Sitzung', isOrganizer: true, attendees: guests })
const invitation = item({ title: 'Sitzung', isInvitation: true, attendees: guests })
const occurrence = item({ title: 'Stand-up', isSeries: true, recurrenceId: 'r1' })

describe('Frage vor dem Speichern', () => {
  it('fragt nichts bei einem gewöhnlichen Eintrag', () => {
    expect(questionFor(plain, local, 'change')).toBeNull()
    expect(questionFor(plain, local, 'delete')).toBeNull()
  })

  it('fragt den Organisator beim Ändern und Löschen nach der Mitteilung', () => {
    expect(questionFor(organized, local, 'change')).toEqual({
      operation: 'change',
      title: 'Sitzung',
      calendarName: 'Arbeit',
      askScope: false,
      notify: 'ask',
      guestCount: 2,
    })
    expect(questionFor(organized, local, 'delete')?.notify).toBe('ask')
  })

  it('fragt nicht, wenn niemand eingeladen ist oder der Eintrag eine Aufgabe ist', () => {
    expect(questionFor({ ...organized, attendees: [] }, local, 'change')).toBeNull()
    expect(questionFor({ ...organized, type: 'task' }, local, 'change')).toBeNull()
  })

  it('fragt einen Eingeladenen nur beim Löschen, ob er absagen will', () => {
    expect(questionFor(invitation, local, 'change')).toBeNull()
    expect(questionFor(invitation, local, 'delete')?.notify).toBe('decline')
  })

  it('weiss, wenn der Server des Kalenders selbst benachrichtigt', () => {
    expect(questionFor(organized, server, 'change')).toMatchObject({
      notify: 'server',
      calendarName: 'Firma',
    })
    expect(questionFor(invitation, server, 'delete')?.notify).toBe('server')
  })

  it('fragt bei einem neuen Termin mit Teilnehmern nach der Einladung', () => {
    expect(questionFor({ ...plain, attendees: guests }, local, 'create')).toMatchObject({
      operation: 'create',
      notify: 'ask',
      guestCount: 2,
    })
    expect(questionFor(plain, local, 'create')).toBeNull()
  })

  it('fragt bei einem Vorkommen einer Serie nach dem Umfang, bei der Serie selbst nicht', () => {
    expect(questionFor(occurrence, local, 'change')).toMatchObject({ askScope: true, notify: null })
    expect(questionFor({ ...occurrence, recurrenceId: null }, local, 'change')).toBeNull()
    expect(questionFor(occurrence, local, 'create')).toBeNull()
  })

  it('stellt beide Fragen zusammen', () => {
    expect(
      questionFor({ ...organized, isSeries: true, recurrenceId: 'r1' }, local, 'delete'),
    ).toMatchObject({ askScope: true, notify: 'ask' })
  })
})

describe('Antwort', () => {
  const ask = questionFor(organized, local, 'change')
  const viaServer = questionFor(organized, server, 'change')
  const scope = questionFor(occurrence, local, 'change')

  it('wird zu den Angaben fürs Speichern', () => {
    expect(writeOptions(null, {})).toEqual({})
    expect(writeOptions(ask, { notify: true })).toEqual({ notify: true })
    expect(writeOptions(ask, { notify: false })).toEqual({ notify: false })
    expect(writeOptions(scope, { scope: 'this' })).toEqual({ scope: 'this' })
    // Der Server verschickt selbst: Das Add-in verschickt nicht zusätzlich
    expect(writeOptions(viaServer, {})).toEqual({})
  })

  it('weiss, ob eine Mitteilung hinausging', () => {
    expect(wasNotified(null, {})).toBe(false)
    expect(wasNotified(ask, { notify: true })).toBe(true)
    expect(wasNotified(ask, { notify: false })).toBe(false)
    expect(wasNotified(viaServer, {})).toBe(true)
    expect(wasNotified(scope, { scope: 'all' })).toBe(false)
  })
})

describe('Rückgängig', () => {
  const at = (day: number, hour: number) => new Date(2027, 0, day, hour).getTime()
  const before = item({ id: 'a', startMs: at(12, 9), endMs: at(12, 10), title: 'Alt' })

  it('setzt genau die geänderten Felder auf den alten Wert', () => {
    const saved = { ...before, startMs: at(14, 11), endMs: at(14, 12) }

    expect(undoChanges(before, { startMs: at(14, 11), endMs: at(14, 12) }, saved, {})).toEqual({
      item: saved,
      changes: { startMs: at(12, 9), endMs: at(12, 10) },
      options: {},
    })
  })

  it('schiebt bei «alle Vorkommen» die Serie um denselben Schritt zurück', () => {
    const one = { ...before, isSeries: true, recurrenceId: 'r3' }
    // Die Serie beginnt am 10.; nach dem Verschieben um zwei Tage und zwei Stunden am 12.
    const series = { ...one, recurrenceId: null, startMs: at(12, 11), endMs: at(12, 12) }

    expect(
      undoChanges(one, { startMs: at(14, 11), endMs: at(14, 12), title: 'Neu' }, series, {
        scope: 'all',
      }),
    ).toEqual({
      item: series,
      changes: { startMs: at(10, 9), endMs: at(10, 10), title: 'Alt' },
      options: { scope: 'all' },
    })
  })
})
