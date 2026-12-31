import { describe, expect, it } from 'vitest'
import { calendar, item } from '../../../tests/support/items'
import type { Attendee } from '../calendar/types'
import {
  groupQuestion,
  impliedScope,
  questionFor,
  undoChanges,
  wasNotified,
  writeOptions,
} from './question'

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

describe('Was die Eingeladenen und die Serie betrifft', () => {
  it('fragt nur, wenn sich Zeit, Ort, Titel oder Beschreibung ändern (V12)', () => {
    expect(questionFor(organized, local, 'change', { reminders: [] })).toBeNull()
    expect(questionFor(organized, local, 'change', { location: 'Saal 2' })?.notify).toBe('ask')
    expect(questionFor(organized, local, 'change', { title: 'Runde' })?.notify).toBe('ask')
    expect(questionFor(organized, local, 'change', { startMs: 1, endMs: 2 })?.notify).toBe('ask')
    expect(questionFor(organized, local, 'change', { descriptionText: 'Neu' })?.notify).toBe('ask')
    // Löschen betrifft die Eingeladenen immer
    expect(questionFor(organized, local, 'delete')?.notify).toBe('ask')
  })

  it('zählt den User selbst nicht zu den Eingeladenen (V113)', () => {
    const self: Attendee = {
      name: 'Ben Muster',
      email: 'ben.muster@example.org',
      status: 'accepted',
      isOrganizer: true,
    }
    const withSelf = item({ title: 'Sitzung', isOrganizer: true, attendees: [self, ...guests] })

    expect(questionFor(withSelf, local, 'change')?.guestCount).toBe(2)
    expect(questionFor({ ...withSelf, attendees: [self] }, local, 'change')).toBeNull()
  })

  it('hakt ein Vorkommen einer Serie ohne Frage ab: Es gilt für dieses (V112)', () => {
    const chore = item({ type: 'task', title: 'Giessen', isSeries: true, recurrenceId: 'r1' })

    expect(questionFor(chore, local, 'change', { isCompleted: true })).toBeNull()
    expect(impliedScope(chore, { isCompleted: true })).toBe('this')
    expect(impliedScope(chore, { isCompleted: true, startMs: 1 })).toBeNull()
    expect(impliedScope({ ...chore, recurrenceId: null }, { isCompleted: true })).toBeNull()
    expect(questionFor(chore, local, 'change', { startMs: 1, endMs: 2 })?.askScope).toBe(true)
  })

  it('beendet «wartet auf …» ohne Frage für die ganze Serie (V172)', () => {
    const chore = item({ type: 'task', title: 'Giessen', isSeries: true, recurrenceId: 'r1' })

    expect(impliedScope(chore, { waiting: null })).toBe('all')
    expect(questionFor(chore, local, 'change', { waiting: null })).toBeNull()
    expect(impliedScope(chore, { waiting: null, title: 'Neu' })).toBeNull()
    expect(impliedScope({ ...chore, recurrenceId: null }, { waiting: null })).toBeNull()
  })

  it('ändert die Wiederholung ohne Frage für die ganze Serie', () => {
    expect(impliedScope(occurrence, { repeat: 'weekly' })).toBe('all')
    expect(impliedScope(occurrence, { title: 'Neu', repeatUntilMs: 5 })).toBe('all')
    expect(questionFor(occurrence, local, 'change', { repeat: 'none', title: 'Neu' })).toBeNull()
    expect(impliedScope(plain, { repeat: 'weekly' })).toBeNull()
  })

  it('fragt nach der Einladung, sobald jemand dazukommt oder wegfällt', () => {
    const [anna, beat] = guests as [Attendee, Attendee]

    expect(questionFor(plain, local, 'change', { attendees: [anna] })).toMatchObject({
      notify: 'ask',
      guestCount: 1,
    })
    expect(questionFor(organized, local, 'change', { attendees: [anna] })).toMatchObject({
      notify: 'ask',
      guestCount: 1,
    })
    // Der Letzte fällt weg: Gefragt wird nach der Absage an die bisher Eingeladenen
    expect(questionFor(organized, local, 'change', { attendees: [] })).toMatchObject({
      notify: 'ask',
      guestCount: 2,
    })
    expect(questionFor(plain, local, 'change', { attendees: [] })).toBeNull()
    expect(questionFor(plain, server, 'change', { attendees: [anna, beat] })?.notify).toBe('server')
  })

  it('fragt nicht, wenn ein Eingeladener die Liste ändert', () => {
    expect(questionFor(invitation, local, 'change', { attendees: [] })).toBeNull()
  })

  it('fragt nicht nach einer Mitteilung, wenn keine Absenderadresse da ist (V123)', () => {
    const mute = calendar({ name: 'Ohne Konto', hasSender: false })

    expect(questionFor(plain, mute, 'change', { attendees: guests })).toBeNull()
    expect(questionFor(organized, mute, 'delete')).toBeNull()
    expect(questionFor(invitation, mute, 'delete')).toBeNull()
    // Der Server verschickt mit seiner eigenen Adresse
    expect(questionFor(organized, { ...mute, notifiesAttendees: true }, 'delete')).toMatchObject({
      notify: 'server',
    })
  })
})

describe('Eine Frage für mehrere verknüpfte Termine (K15.6)', () => {
  const step = (entry = organized, where = local) => ({ item: entry, calendar: where })

  it('fragt nichts, solange niemand eingeladen ist', () => {
    expect(groupQuestion([step(plain), step(plain)], 'delete')).toBeNull()
  })

  it('fragt einmal und nennt die Zahl der Termine mit Eingeladenen', () => {
    expect(groupQuestion([step(plain), step(), step()], 'delete')).toMatchObject({
      operation: 'delete',
      notify: 'ask',
      eventCount: 2,
      guestCount: 2,
      askScope: false,
    })
  })

  it('fragt bei einem einzigen Termin wie sonst auch', () => {
    expect(groupQuestion([step()], 'delete')?.eventCount).toBeUndefined()
  })

  it('sagt, dass der Server selbst verschickt; danach gibt es kein «Rückgängig»', () => {
    const question = groupQuestion([step(organized, server), step(organized, server)], 'create')
    expect(question).toMatchObject({ notify: 'server', calendarName: 'Firma', eventCount: 2 })
    expect(wasNotified(question, {})).toBe(true)
  })

  it('verschweigt bei gemischten Kalendern nicht, dass ein Server trotzdem verschickt', () => {
    const question = groupQuestion([step(), step(organized, server)], 'delete')
    expect(question).toMatchObject({ notify: 'ask', serverAnyway: 'Firma' })
    expect(wasNotified(question, { notify: false })).toBe(true)
  })

  it('«provisorisch» wird «definitiv»: Das geht die Eingeladenen etwas an', () => {
    expect(questionFor(organized, local, 'change', { isProvisional: false })?.notify).toBe('ask')
    expect(questionFor(organized, local, 'change', { linkId: null })).toBeNull()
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

  it('stellt bei «alle Vorkommen» die Zeiten her, welche die Serie vor dem Speichern hatte', () => {
    const one = { ...before, isSeries: true, recurrenceId: 'r3' }
    // Die Serie begann am 10. und dauerte länger als dieses Vorkommen
    const seriesBefore = { startMs: at(10, 9), endMs: at(10, 12), isAllDay: false }
    const times = { startMs: at(12, 11), endMs: at(12, 12) }
    const series = { ...one, recurrenceId: null, ...times, seriesBefore }

    expect(
      undoChanges(one, { startMs: at(14, 11), endMs: at(14, 12), title: 'Neu' }, series, {
        scope: 'all',
      }),
    ).toEqual({
      item: series,
      changes: { startMs: at(10, 9), endMs: at(10, 12), title: 'Alt' },
      options: { scope: 'all' },
    })
  })

  it('macht die Serie nicht ganztägig, wenn nur das geänderte Vorkommen es war', () => {
    const one = item({ isSeries: true, recurrenceId: 'r3', isAllDay: true })
    const seriesBefore = { startMs: at(10, 9), endMs: at(10, 10), isAllDay: false }
    const series = { ...one, recurrenceId: null, seriesBefore }

    const undo = undoChanges(one, { isAllDay: false }, series, { scope: 'all' })

    expect(undo.changes).toEqual({ isAllDay: false })
  })
})
