import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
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
)

let thunderbird: RunningThunderbird
let client: CalendarClient
let calendarId: string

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
})
afterAll(async () => {
  await thunderbird?.stop()
})
beforeEach(async () => {
  await client.sentInvitations()
})

describe('Mitteilungen an Eingeladene, wenn der Benutzer eingeladen hat', () => {
  it('schickt nach dem Verschieben die geänderte Einladung an alle Eingeladenen', async () => {
    await call('modifyItem', ref('verschieben'), moveTo(5), 'all')

    expect(await client.sentInvitations()).toMatchObject([
      { method: 'REQUEST', to: BOTH, title: 'verschieben' },
    ])
  })

  it('schickt auch eine Änderung des Titels', async () => {
    await call('modifyItem', ref('umbenennen'), { title: 'Neuer Name' }, 'all')

    expect(await client.sentInvitations()).toMatchObject([
      { method: 'REQUEST', to: BOTH, title: 'Neuer Name' },
    ])
  })

  it('sagt nach dem Löschen bei allen Eingeladenen ab', async () => {
    await call('deleteItem', ref('absagen'), 'all')

    expect(await client.sentInvitations()).toMatchObject([
      { method: 'CANCEL', to: BOTH, title: 'absagen' },
    ])
  })

  it('behandelt einen Termin ohne Organisator als eigenen', async () => {
    await call('modifyItem', ref('ohne-organisator'), moveTo(6), 'all')

    expect(await client.sentInvitations()).toMatchObject([{ method: 'REQUEST', to: BOTH }])
  })

  it('meldet die Änderung eines einzelnen Vorkommens einer Serie', async () => {
    await call('modifyItem', ref('serie', '20270413T090000Z'), moveTo(13), 'this')

    expect(await client.sentInvitations()).toMatchObject([
      { method: 'REQUEST', to: BOTH, title: 'serie', recurrenceId: '20270413T090000Z' },
    ])
  })

  it('sagt ein einzelnes gelöschtes Vorkommen einer Serie ab', async () => {
    await call('deleteItem', ref('serie', '20270414T090000Z'), 'this')

    expect(await client.sentInvitations()).toMatchObject([
      { method: 'CANCEL', to: BOTH, title: 'serie', recurrenceId: '20270414T090000Z' },
    ])
  })
})

describe('Keine Mitteilung', () => {
  it('wenn beim Termin «Teilnehmer benachrichtigen» abgewählt ist', async () => {
    await call('modifyItem', ref('abgewaehlt'), moveTo(7), 'all')
    await call('deleteItem', ref('abgewaehlt'), 'all')

    expect(await client.sentInvitations()).toEqual([])
  })

  it('wenn ein anderer eingeladen hat und der Benutzer nicht eingeladen ist', async () => {
    await call('modifyItem', ref('fremd'), moveTo(7), 'all')
    await call('deleteItem', ref('fremd'), 'all')

    expect(await client.sentInvitations()).toEqual([])
  })

  it('wenn der Termin keine Eingeladenen hat', async () => {
    await call('modifyItem', ref('allein'), moveTo(8), 'all')
    await call('deleteItem', ref('allein'), 'all')
    await call('addItem', { calendarId, type: 'event', title: 'Neu', ...moveTo(8) })

    expect(await client.sentInvitations()).toEqual([])
  })

  it('wenn der Benutzer einen Termin verschiebt, zu dem er nur eingeladen ist', async () => {
    await call('modifyItem', ref('eingeladen-verschieben'), moveTo(9), 'all')

    expect(await client.sentInvitations()).toEqual([])
  })
})

describe('Mitteilung an den Organisator, wenn der Benutzer eingeladen ist', () => {
  it('sagt beim Organisator ab, wenn der Benutzer den Termin löscht', async () => {
    await call('deleteItem', ref('eingeladen'), 'all')

    expect(await client.sentInvitations()).toMatchObject([
      { method: 'REPLY', to: ['mailto:olga@example.com'], statuses: ['DECLINED'] },
    ])
  })
})
