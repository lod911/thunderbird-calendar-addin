import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type {
  Calendar,
  CalendarChange,
  CalendarItems,
  Change,
  Item,
} from '../../src/core/calendar/types'
import { ics } from '../support/ics'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

const HOUR = 3_600_000
const utc = (month: number, day: number, hour = 0, minute = 0) =>
  Date.UTC(2027, month - 1, day, hour, minute)

// Alles erfunden. Woche vom 1. bis 7. März 2027; die Serie läuft über die Umstellung auf
// Sommerzeit am 28. März 2027.
const ENTRIES = ics(
  `BEGIN:VEVENT
   UID:termin
   SUMMARY:Sitzung Zürich
   DTSTART;TZID=Europe/Zurich:20270302T090000
   DTEND;TZID=Europe/Zurich:20270302T100000
   LOCATION:Zimmer 3
   DESCRIPTION:Traktanden besprechen
   LAST-MODIFIED:20270201T120000Z
   BEGIN:VALARM
   ACTION:DISPLAY
   TRIGGER:-PT30M
   DESCRIPTION:Erinnerung
   END:VALARM
   END:VEVENT`,
  `BEGIN:VEVENT
   UID:new-york
   SUMMARY:Anruf New York
   DTSTART;TZID=America/New_York:20270302T100000
   DTEND;TZID=America/New_York:20270302T110000
   END:VEVENT`,
  `BEGIN:VEVENT
   UID:ganztaegig
   SUMMARY:Ganztägig
   DTSTART;VALUE=DATE:20270303
   DTEND;VALUE=DATE:20270304
   END:VEVENT`,
  `BEGIN:VEVENT
   UID:mehrtaegig
   SUMMARY:Mehrtägig
   DTSTART;VALUE=DATE:20270304
   DTEND;VALUE=DATE:20270307
   END:VEVENT`,
  `BEGIN:VEVENT
   UID:serie
   SUMMARY:Serie
   DTSTART;TZID=Europe/Zurich:20270327T090000
   DTEND;TZID=Europe/Zurich:20270327T093000
   RRULE:FREQ=DAILY;COUNT=3
   END:VEVENT`,
  `BEGIN:VEVENT
   UID:einladung
   SUMMARY:Einladung
   DTSTART;TZID=Europe/Zurich:20270305T140000
   DTEND;TZID=Europe/Zurich:20270305T150000
   ORGANIZER;CN=Olga Organisatorin:mailto:olga@example.com
   ATTENDEE;CN=Ben Muster;PARTSTAT=NEEDS-ACTION:mailto:ben.muster@example.com
   ATTENDEE;CN=Anna Beispiel;PARTSTAT=ACCEPTED:mailto:anna@example.com
   END:VEVENT`,
  `BEGIN:VTODO
   UID:aufgabe
   SUMMARY:Aufgabe
   DTSTART;TZID=Europe/Zurich:20270305T080000
   DUE;TZID=Europe/Zurich:20270305T083000
   PERCENT-COMPLETE:40
   END:VTODO`,
  `BEGIN:VTODO
   UID:nur-faellig
   SUMMARY:Nur fällig
   DUE;VALUE=DATE:20270306
   END:VTODO`,
  `BEGIN:VTODO
   UID:ungeplant
   SUMMARY:Ungeplante Aufgabe
   END:VTODO`,
  `BEGIN:VTODO
   UID:erledigt
   SUMMARY:Erledigte Aufgabe
   STATUS:COMPLETED
   PERCENT-COMPLETE:100
   COMPLETED:20270301T120000Z
   END:VTODO`,
)

const PROTECTED = ics(
  `BEGIN:VEVENT
   UID:geschuetzt
   SUMMARY:Geschützter Termin
   DTSTART;TZID=Europe/Zurich:20270302T120000
   DTEND;TZID=Europe/Zurich:20270302T130000
   END:VEVENT`,
)

let thunderbird: RunningThunderbird
let client: CalendarClient
let calendarId: string
let protectedId: string

const itemsOf = (results: CalendarItems[], id = calendarId) =>
  results.find((result) => result.calendarId === id)?.items ?? []
const byId = (items: Item[]) => Object.fromEntries(items.map((item) => [item.id, item]))
/** Mitternacht eines Tages, so wie die Seite des Kalender-Tabs sie rechnet */
const localMidnight = (month: number, day: number) =>
  client.page<number>(`return new content.Date(2027, ${month - 1}, ${day}).getTime()`)

beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new CalendarClient(thunderbird)
  await client.openCalendarTab()
  calendarId = await client.createCalendar('Prüfung Zürich')
  await client.addIcs(calendarId, ENTRIES)
  protectedId = await client.createCalendar('Nur lesen', '#cf222e')
  await client.addIcs(protectedId, PROTECTED)
  await client.setCalendarReadOnly(protectedId, true)
})
afterAll(async () => {
  await thunderbird?.stop()
})

describe('calendarData: Kalender', () => {
  it('listet die Kalender mit Name, Farbe und Schreibschutz', async () => {
    const calendars = await client.api<Calendar[]>('listCalendars()')

    expect(calendars.find(({ id }) => id === calendarId)).toEqual({
      id: calendarId,
      name: 'Prüfung Zürich',
      color: '#8250df',
      type: 'storage',
      isReadOnly: false,
      isDisabled: false,
      supportsTasks: true,
      notifiesAttendees: false,
      // Das Prüfprofil hat ein Konto: Dessen Adresse dient als Absender
      hasSender: true,
      isShownInThunderbird: true,
    })
    expect(calendars.find(({ id }) => id === protectedId)).toMatchObject({
      name: 'Nur lesen',
      isReadOnly: true,
    })
  })
})

describe('calendarData: Einträge eines Zeitraums', () => {
  let week: Record<string, Item>

  beforeAll(async () => {
    const results = await client.api<CalendarItems[]>(
      `getItems(${utc(2, 28, 23)}, ${utc(3, 7, 23)})`,
    )
    expect(results.map(({ error }) => error)).toEqual(results.map(() => null))
    week = byId(itemsOf(results))
  })

  it('liefert einen Termin mit allen Angaben', () => {
    expect(week.termin).toEqual({
      id: 'termin',
      calendarId,
      type: 'event',
      title: 'Sitzung Zürich',
      startMs: utc(3, 2, 8),
      endMs: utc(3, 2, 9),
      isAllDay: false,
      timezone: 'Europe/Zurich',
      isCompleted: false,
      percentComplete: 0,
      recurrenceId: null,
      isSeries: false,
      repeat: 'none',
      repeatUntilMs: null,
      repeatRule: null,
      location: 'Zimmer 3',
      descriptionText: 'Traktanden besprechen',
      descriptionHtml: expect.stringContaining('Traktanden besprechen'),
      mailId: '',
      mailExcerpt: '',
      waiting: '',
      linkId: null,
      isProvisional: false,
      completedMs: null,
      reminders: [{ minutesBefore: 30 }],
      attendees: [],
      isInvitation: false,
      ownStatus: null,
      isFree: false,
      isCancelled: false,
      isOrganizer: false,
      lastModifiedMs: utc(2, 1, 12),
      isReadOnly: false,
    })
  })

  it('rechnet eine andere Zeitzone in dieselbe Zeitachse um', () => {
    expect(week['new-york']).toMatchObject({
      startMs: utc(3, 2, 15),
      endMs: utc(3, 2, 16),
      timezone: 'America/New_York',
    })
  })

  it('liefert ganztägige Einträge von Mitternacht bis Mitternacht des Folgetags', async () => {
    expect(week.ganztaegig).toMatchObject({
      isAllDay: true,
      startMs: await localMidnight(3, 3),
      endMs: await localMidnight(3, 4),
    })
  })

  it('liefert einen mehrtägigen Eintrag als einen Eintrag über alle Tage', async () => {
    expect(week.mehrtaegig).toMatchObject({
      isAllDay: true,
      startMs: await localMidnight(3, 4),
      endMs: await localMidnight(3, 7),
    })
  })

  it('liefert Aufgaben mit Datum, aber keine ungeplanten', async () => {
    expect(week.aufgabe).toMatchObject({
      type: 'task',
      startMs: utc(3, 5, 7),
      endMs: utc(3, 5, 7, 30),
      isAllDay: false,
      isCompleted: false,
      percentComplete: 40,
    })
    expect(week['nur-faellig']).toMatchObject({
      type: 'task',
      isAllDay: true,
      startMs: await localMidnight(3, 6),
      endMs: await localMidnight(3, 6),
    })
    expect(week.ungeplant).toBeUndefined()
  })

  it('liefert eine Aufgabe, die nur ein Fälligkeitsdatum hat, nur an ihrem Tag', async () => {
    const later = await client.api<CalendarItems[]>(`getItems(${utc(3, 8)}, ${utc(3, 15)})`)

    expect(itemsOf(later).map(({ id }) => id)).toEqual([])
  })

  it('erkennt eine Einladung und nennt die Eingeladenen', () => {
    expect(week.einladung).toMatchObject({
      isInvitation: true,
      isOrganizer: false,
      attendees: [
        { name: 'Ben Muster', email: 'ben.muster@example.com', status: 'pending' },
        { name: 'Anna Beispiel', email: 'anna@example.com', status: 'accepted' },
      ],
    })
  })

  it('kennzeichnet Einträge eines schreibgeschützten Kalenders', async () => {
    const results = await client.api<CalendarItems[]>(`getItems(${utc(3, 1)}, ${utc(3, 8)})`)

    expect(itemsOf(results, protectedId)).toMatchObject([{ id: 'geschuetzt', isReadOnly: true }])
  })

  it('liest auf Wunsch nur die genannten Kalender', async () => {
    const results = await client.api<CalendarItems[]>(
      `getItems(${utc(3, 1)}, ${utc(3, 8)}, ${JSON.stringify([protectedId])})`,
    )

    expect(results.map((entry) => entry.calendarId)).toEqual([protectedId])
    expect(results[0]?.items).toMatchObject([{ id: 'geschuetzt' }])
  })

  it('liefert die Vorkommen einer Serie, auch über die Umstellung auf Sommerzeit', async () => {
    const results = await client.api<CalendarItems[]>(`getItems(${utc(3, 26)}, ${utc(4, 2)})`)
    const occurrences = itemsOf(results).toSorted((a, b) => (a.startMs ?? 0) - (b.startMs ?? 0))

    // 09:00 in Zürich: bis 27. März UTC+1, ab 28. März UTC+2
    expect(occurrences.map(({ startMs }) => startMs)).toEqual([
      utc(3, 27, 8),
      utc(3, 28, 7),
      utc(3, 29, 7),
    ])
    expect(occurrences.map(({ endMs, startMs }) => (endMs ?? 0) - (startMs ?? 0))).toEqual([
      HOUR / 2,
      HOUR / 2,
      HOUR / 2,
    ])
    expect(occurrences.map(({ id, isSeries }) => [id, isSeries])).toEqual([
      ['serie', true],
      ['serie', true],
      ['serie', true],
    ])
    expect(occurrences.map(({ recurrenceId }) => recurrenceId)).toEqual([
      '20270327T080000Z',
      '20270328T070000Z',
      '20270329T070000Z',
    ])
  })
})

describe('calendarData: Aufgaben', () => {
  it('liefert die offenen Aufgaben, auch die ungeplanten', async () => {
    const open = itemsOf(await client.api<CalendarItems[]>('getTasks("open")'))

    expect(open.map(({ id }) => id).sort()).toEqual(['aufgabe', 'nur-faellig', 'ungeplant'])
    expect(byId(open).ungeplant).toMatchObject({
      type: 'task',
      title: 'Ungeplante Aufgabe',
      startMs: null,
      endMs: null,
      isAllDay: false,
      timezone: null,
    })
  })

  it('liefert auf Wunsch auch die erledigten', async () => {
    const all = itemsOf(await client.api<CalendarItems[]>('getTasks("all")'))

    expect(all.map(({ id }) => id).sort()).toEqual([
      'aufgabe',
      'erledigt',
      'nur-faellig',
      'ungeplant',
    ])
    expect(byId(all).erledigt).toMatchObject({ isCompleted: true, percentComplete: 100 })
  })
})

describe('calendarData: Änderungen', () => {
  it('meldet, was im alten Kalender angelegt, geändert und gelöscht wird', async () => {
    await client.watch('onChange')

    await client.addIcs(
      calendarId,
      ics(
        `BEGIN:VEVENT
         UID:neu
         SUMMARY:Neu
         DTSTART:20270310T100000Z
         DTEND:20270310T110000Z
         END:VEVENT`,
      ),
    )
    await client.chrome(
      `const { cal } = ChromeUtils.importESModule('resource:///modules/calendar/calUtils.sys.mjs');
       const calendar = cal.manager.getCalendarById(arguments[0]);
       const item = await calendar.getItem('neu');
       const changed = item.clone();
       changed.title = 'Umbenannt';
       await calendar.modifyItem(changed, item);
       await calendar.deleteItem(await calendar.getItem('neu'));`,
      [calendarId],
    )

    const changes = await client.waitFor('drei Meldungen', async () => {
      const seen = await client.events<Change>('onChange')
      return seen.length >= 3 ? seen : null
    })
    expect(changes.map(({ what, item }) => [what, item.id, item.title])).toEqual([
      ['added', 'neu', 'Neu'],
      ['modified', 'neu', 'Umbenannt'],
      ['deleted', 'neu', 'Umbenannt'],
    ])
    expect(changes[0]?.item).toMatchObject({ calendarId, startMs: utc(3, 10, 10) })
  })

  it('meldet neue, geänderte und entfernte Kalender', async () => {
    await client.watch('onCalendarChange')

    const id = await client.createCalendar('Kommt und geht')
    await client.chrome(
      `const { cal } = ChromeUtils.importESModule('resource:///modules/calendar/calUtils.sys.mjs');
       const calendar = cal.manager.getCalendarById(arguments[0]);
       calendar.name = 'Heisst jetzt anders';
       cal.manager.removeCalendar(calendar);`,
      [id],
    )

    const changes = await client.waitFor('Meldungen zum Kalender', async () => {
      const seen = await client.events<CalendarChange>('onCalendarChange')
      return seen.some(({ what }) => what === 'removed') ? seen : null
    })
    const mine = changes.filter((change) => change.calendarId === id).map(({ what }) => what)
    expect(mine[0]).toBe('added')
    expect(mine).toContain('modified')
    expect(mine.at(-1)).toBe('removed')
  })
})
