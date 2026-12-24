import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { CalendarItems, Item } from '../../src/core/calendar/types'
import { ics } from '../support/ics'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

const HOUR = 3_600_000
const utc = (month: number, day: number, hour = 0) => Date.UTC(2027, month - 1, day, hour)

const OWN = 'ORGANIZER;CN=Ben Muster:mailto:ben.muster@example.com'
const GUESTS = `ATTENDEE;CN=Anna Beispiel;PARTSTAT=ACCEPTED:mailto:anna@example.com
   ATTENDEE;CN=Cara Probe;PARTSTAT=NEEDS-ACTION:mailto:cara@example.com`
const BOTH = ['mailto:anna@example.com', 'mailto:cara@example.com']

const event = (uid: string, day: number, ...lines: string[]) =>
  `BEGIN:VEVENT
   UID:${uid}
   SUMMARY:${uid}
   DTSTAMP:20260105T080000Z
   DTSTART:202704${String(day).padStart(2, '0')}T090000Z
   DTEND:202704${String(day).padStart(2, '0')}T100000Z
   ${lines.join('\n')}
   END:VEVENT`

// Alles erfunden. Das Testkonto des Profils ist ben.muster@example.com.
const ENTRIES = ics(
  event('verschieben', 5, OWN, GUESTS),
  event('umbenennen', 5, OWN, GUESTS),
  event('absagen', 6, OWN, GUESTS),
  event('ohne-organisator', 6, GUESTS),
  event('abgewaehlt', 7, OWN, GUESTS, 'X-MOZ-SEND-INVITATIONS:FALSE'),
  event('fremd', 7, 'ORGANIZER:mailto:fremd@example.com', GUESTS),
  event('allein', 8),
  event('ohne-ja', 8, OWN, GUESTS),
  event('nein', 8, OWN, GUESTS),
  event('serie', 12, OWN, GUESTS, 'RRULE:FREQ=DAILY;COUNT=4'),
  event(
    'eingeladen',
    9,
    'ORGANIZER;CN=Olga Organisatorin:mailto:olga@example.com',
    'ATTENDEE;CN=Ben Muster;PARTSTAT=ACCEPTED:mailto:ben.muster@example.com',
    'ATTENDEE;CN=Anna Beispiel;PARTSTAT=ACCEPTED:mailto:anna@example.com',
  ),
  event(
    'eingeladen-verschieben',
    9,
    'ORGANIZER;CN=Olga Organisatorin:mailto:olga@example.com',
    'ATTENDEE;CN=Ben Muster;PARTSTAT=ACCEPTED:mailto:ben.muster@example.com',
  ),
  event(
    'eingeladen-ohne-ja',
    9,
    'ORGANIZER;CN=Olga Organisatorin:mailto:olga@example.com',
    'ATTENDEE;CN=Ben Muster;PARTSTAT=ACCEPTED:mailto:ben.muster@example.com',
  ),
  event('frei', 10, 'TRANSP:TRANSPARENT'),
  event('abgesagt', 10, 'STATUS:CANCELLED'),
  ...['DECLINED', 'TENTATIVE', 'NEEDS-ACTION'].map((answer) =>
    event(
      `antwort-${answer.toLowerCase()}`,
      10,
      'ORGANIZER;CN=Olga Organisatorin:mailto:olga@example.com',
      `ATTENDEE;CN=Ben Muster;PARTSTAT=${answer}:mailto:ben.muster@example.com`,
    ),
  ),
)

const NOTIFY = true

let thunderbird: RunningThunderbird
let client: CalendarClient
let calendarId: string
let roles: Record<string, Pick<Item, 'isOrganizer' | 'isInvitation'>>
let marks: Record<string, Pick<Item, 'ownStatus' | 'isFree' | 'isCancelled'>>

const call = <T>(name: string, ...args: unknown[]) =>
  client.api<T>(`${name}(${args.map((arg) => JSON.stringify(arg)).join(', ')})`)
const ref = (id: string, recurrenceId: string | null = null) => ({ calendarId, id, recurrenceId })
const moveTo = (day: number) => ({ startMs: utc(4, day, 14), endMs: utc(4, day, 14) + HOUR })

beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new CalendarClient(thunderbird)
  await client.openCalendarTab()
  await client.catchInvitations()
  calendarId = await client.createCalendar('Einladungen')
  await client.addIcs(calendarId, ENTRIES)
  const read = await call<CalendarItems[]>('getItems', utc(4, 5), utc(4, 13), [calendarId])
  roles = Object.fromEntries(
    (read[0]?.items ?? []).map(({ id, isOrganizer, isInvitation }) => [
      id,
      { isOrganizer, isInvitation },
    ]),
  )
  marks = Object.fromEntries(
    (read[0]?.items ?? []).map(({ id, ownStatus, isFree, isCancelled }) => [
      id,
      { ownStatus, isFree, isCancelled },
    ]),
  )
})
afterAll(async () => {
  await thunderbird?.stop()
})
beforeEach(async () => {
  await client.sentInvitations()
})

describe('Rolle des Benutzers, damit die Oberfläche vor dem Speichern fragen kann', () => {
  it('kennzeichnet Termine, zu denen der Benutzer eingeladen hat', () => {
    expect(roles.verschieben).toEqual({ isOrganizer: true, isInvitation: false })
    expect(roles['ohne-organisator']).toEqual({ isOrganizer: true, isInvitation: false })
    expect(roles.serie).toEqual({ isOrganizer: true, isInvitation: false })
  })

  it('kennzeichnet Termine, zu denen der Benutzer eingeladen ist', () => {
    expect(roles.eingeladen).toEqual({ isOrganizer: false, isInvitation: true })
  })

  it('kennzeichnet fremde Termine und Termine ohne Eingeladene nicht', () => {
    expect(roles.fremd).toEqual({ isOrganizer: false, isInvitation: false })
    expect(roles.allein).toEqual({ isOrganizer: false, isInvitation: false })
  })
})

describe('Was für «besetzt» gebraucht wird (V151)', () => {
  it('liefert die eigene Antwort auf eine Einladung', () => {
    expect(marks.eingeladen?.ownStatus).toBe('accepted')
    expect(marks['antwort-declined']?.ownStatus).toBe('declined')
    expect(marks['antwort-tentative']?.ownStatus).toBe('tentative')
    expect(marks['antwort-needs-action']?.ownStatus).toBe('pending')
  })

  it('liefert keine eigene Antwort, wo der Benutzer nicht eingeladen ist', () => {
    expect(marks.verschieben?.ownStatus).toBeNull()
    expect(marks.fremd?.ownStatus).toBeNull()
    expect(marks.allein?.ownStatus).toBeNull()
  })

  it('kennzeichnet als «frei» markierte und abgesagte Termine', () => {
    expect(marks.frei).toEqual({ ownStatus: null, isFree: true, isCancelled: false })
    expect(marks.abgesagt).toEqual({ ownStatus: null, isFree: false, isCancelled: true })
    expect(marks.allein).toEqual({ ownStatus: null, isFree: false, isCancelled: false })
  })
})

describe('Ohne ausdrückliches Ja geht nichts hinaus', () => {
  it('wenn der Aufruf nichts zum Verständigen sagt', async () => {
    await call('modifyItem', ref('ohne-ja'), moveTo(8), 'all')
    await call('deleteItem', ref('ohne-ja'), 'all')
    await call('deleteItem', ref('eingeladen-ohne-ja'), 'all')

    expect(await client.sentInvitations()).toEqual([])
  })

  it('wenn der Benutzer Nein gewählt hat', async () => {
    await call('modifyItem', ref('nein'), moveTo(8), 'all', false)
    await call('deleteItem', ref('nein'), 'all', false)

    expect(await client.sentInvitations()).toEqual([])
  })
})

describe('Mit Ja, wenn der Benutzer eingeladen hat', () => {
  it('schickt nach dem Verschieben die geänderte Einladung an alle Eingeladenen', async () => {
    await call('modifyItem', ref('verschieben'), moveTo(5), 'all', NOTIFY)

    expect(await client.sentInvitations()).toMatchObject([
      { method: 'REQUEST', to: BOTH, title: 'verschieben' },
    ])
  })

  it('schickt auch eine Änderung des Titels', async () => {
    await call('modifyItem', ref('umbenennen'), { title: 'Neuer Name' }, 'all', NOTIFY)

    expect(await client.sentInvitations()).toMatchObject([
      { method: 'REQUEST', to: BOTH, title: 'Neuer Name' },
    ])
  })

  it('sagt nach dem Löschen bei allen Eingeladenen ab', async () => {
    await call('deleteItem', ref('absagen'), 'all', NOTIFY)

    expect(await client.sentInvitations()).toMatchObject([
      { method: 'CANCEL', to: BOTH, title: 'absagen' },
    ])
  })

  it('behandelt einen Termin ohne Organisator als eigenen', async () => {
    await call('modifyItem', ref('ohne-organisator'), moveTo(6), 'all', NOTIFY)

    expect(await client.sentInvitations()).toMatchObject([{ method: 'REQUEST', to: BOTH }])
  })

  it('meldet die Änderung eines einzelnen Vorkommens einer Serie', async () => {
    await call('modifyItem', ref('serie', '20270413T090000Z'), moveTo(13), 'this', NOTIFY)

    expect(await client.sentInvitations()).toMatchObject([
      { method: 'REQUEST', to: BOTH, title: 'serie', recurrenceId: '20270413T090000Z' },
    ])
  })

  it('sagt ein einzelnes gelöschtes Vorkommen einer Serie ab', async () => {
    await call('deleteItem', ref('serie', '20270414T090000Z'), 'this', NOTIFY)

    expect(await client.sentInvitations()).toMatchObject([
      { method: 'CANCEL', to: BOTH, title: 'serie', recurrenceId: '20270414T090000Z' },
    ])
  })

  it('schickt auch, wenn beim Termin früher «Teilnehmer benachrichtigen» abgewählt war', async () => {
    await call('modifyItem', ref('abgewaehlt'), moveTo(7), 'all', NOTIFY)

    expect(await client.sentInvitations()).toMatchObject([{ method: 'REQUEST', to: BOTH }])
  })
})

describe('Mit Ja, aber ohne Empfänger', () => {
  it('schickt nichts, wenn ein anderer eingeladen hat und der Benutzer nicht eingeladen ist', async () => {
    await call('modifyItem', ref('fremd'), moveTo(7), 'all', NOTIFY)
    await call('deleteItem', ref('fremd'), 'all', NOTIFY)

    expect(await client.sentInvitations()).toEqual([])
  })

  it('schickt nichts, wenn der Termin keine Eingeladenen hat', async () => {
    await call('modifyItem', ref('allein'), moveTo(8), 'all', NOTIFY)
    await call('deleteItem', ref('allein'), 'all', NOTIFY)
    await call('addItem', { calendarId, type: 'event', title: 'Neu', ...moveTo(8) }, NOTIFY)

    expect(await client.sentInvitations()).toEqual([])
  })

  it('schickt nichts, wenn der Benutzer einen Termin verschiebt, zu dem er nur eingeladen ist', async () => {
    await call('modifyItem', ref('eingeladen-verschieben'), moveTo(9), 'all', NOTIFY)

    expect(await client.sentInvitations()).toEqual([])
  })
})

describe('Mit Ja, wenn der Benutzer eingeladen ist', () => {
  it('sagt beim Organisator ab, wenn der Benutzer den Termin löscht', async () => {
    await call('deleteItem', ref('eingeladen'), 'all', NOTIFY)

    expect(await client.sentInvitations()).toMatchObject([
      { method: 'REPLY', to: ['mailto:olga@example.com'], statuses: ['DECLINED'] },
    ])
  })
})
