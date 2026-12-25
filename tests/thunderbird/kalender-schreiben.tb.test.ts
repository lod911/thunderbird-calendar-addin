import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { CalendarItems, Item } from '../../src/core/calendar/types'
import { ics } from '../support/ics'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

const HOUR = 3_600_000
const utc = (month: number, day: number, hour = 0, minute = 0) =>
  Date.UTC(2027, month - 1, day, hour, minute)

// Alles erfunden. X-FREMD und CATEGORIES stehen für Angaben, die Linus-Kalender nicht kennt.
const ENTRIES = ics(
  `BEGIN:VEVENT
   UID:termin
   SUMMARY:Sitzung
   DTSTART;TZID=America/New_York:20270302T100000
   DTEND;TZID=America/New_York:20270302T110000
   LOCATION:Zimmer 3
   CATEGORIES:Projekt
   X-FREMD;X-ART=Test:bleibt erhalten
   BEGIN:VALARM
   ACTION:DISPLAY
   TRIGGER:-PT10M
   DESCRIPTION:Erinnerung
   END:VALARM
   END:VEVENT`,
  `BEGIN:VEVENT
   UID:serie
   SUMMARY:Serie
   DTSTART;TZID=Europe/Zurich:20270308T090000
   DTEND;TZID=Europe/Zurich:20270308T093000
   RRULE:FREQ=DAILY;COUNT=4
   END:VEVENT`,
  `BEGIN:VEVENT
   UID:serie-loeschen
   SUMMARY:Serie zum Löschen
   DTSTART;TZID=Europe/Zurich:20270315T090000
   DTEND;TZID=Europe/Zurich:20270315T093000
   RRULE:FREQ=DAILY;COUNT=3
   END:VEVENT`,
  `BEGIN:VTODO
   UID:aufgabe
   SUMMARY:Aufgabe
   DTSTART;TZID=Europe/Zurich:20270305T080000
   DUE;TZID=Europe/Zurich:20270305T083000
   END:VTODO`,
  `BEGIN:VTODO
   UID:nur-faellig
   SUMMARY:Nur fällig
   DUE;VALUE=DATE:20270306
   END:VTODO`,
)

let thunderbird: RunningThunderbird
let client: CalendarClient
let calendarId: string
let protectedId: string

const call = <T>(name: string, ...args: unknown[]) =>
  client.api<T>(`${name}(${args.map((arg) => JSON.stringify(arg)).join(', ')})`)
/** Die Meldung des Fehlers, den der Aufruf auslöst */
const failure = (name: string, ...args: unknown[]) =>
  call(name, ...args).then(
    () => 'kein Fehler',
    (error: Error) => /Fehler in der Seite: (.*)/s.exec(error.message)?.[1] ?? error.message,
  )
const ref = (id: string, recurrenceId: string | null = null) => ({ calendarId, id, recurrenceId })
const read = async (startMs: number, endMs: number) =>
  (
    (await call<CalendarItems[]>('getItems', startMs, endMs)).find(
      (result) => result.calendarId === calendarId,
    )?.items ?? []
  ).toSorted((a, b) => (a.startMs ?? 0) - (b.startMs ?? 0))
const localMidnight = (month: number, day: number) =>
  client.page<number>(`return new content.Date(2027, ${month - 1}, ${day}).getTime()`)
/** Der gespeicherte Eintrag ohne die Zeilen, die Thunderbird bei jeder Änderung selbst setzt */
const stored = async (id: string) =>
  ((await client.storedIcs(calendarId, id)) ?? '')
    .split(/\r?\n/)
    .filter((line) => line && !/^(LAST-MODIFIED|DTSTAMP|SEQUENCE|X-MOZ-GENERATION)[:;]/.test(line))

beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new CalendarClient(thunderbird)
  await client.openCalendarTab()
  calendarId = await client.createCalendar('Schreiben')
  await client.addIcs(calendarId, ENTRIES)
  protectedId = await client.createCalendar('Nur lesen')
  await client.addIcs(
    protectedId,
    ics(
      `BEGIN:VEVENT
       UID:geschuetzt
       SUMMARY:Geschützt
       DTSTART:20270302T120000Z
       DTEND:20270302T130000Z
       END:VEVENT`,
    ),
  )
  await client.setCalendarReadOnly(protectedId, true)
})
afterAll(async () => {
  await thunderbird?.stop()
})

describe('calendarData: ändern', () => {
  it('ändert nur die genannten Felder; Unbekanntes bleibt erhalten', async () => {
    const before = await stored('termin')

    const item = await call<Item>('modifyItem', ref('termin'), { title: 'Umbenannt' }, 'all')

    expect(item).toMatchObject({ id: 'termin', title: 'Umbenannt', startMs: utc(3, 2, 15) })
    const after = await stored('termin')
    expect(after).toEqual(
      before.map((line) => (line === 'SUMMARY:Sitzung' ? 'SUMMARY:Umbenannt' : line)),
    )
    expect(after).toContain('X-FREMD;X-ART=Test:bleibt erhalten')
    expect(after).toContain('CATEGORIES:Projekt')
    expect(after).toContain('TRIGGER:-PT10M')
  })

  it('verschiebt einen Termin und behält dessen Zeitzone', async () => {
    const item = await call<Item>(
      'modifyItem',
      ref('termin'),
      { startMs: utc(3, 3, 16), endMs: utc(3, 3, 18) },
      'all',
    )

    expect(item).toMatchObject({
      startMs: utc(3, 3, 16),
      endMs: utc(3, 3, 18),
      timezone: 'America/New_York',
    })
    const after = await stored('termin')
    expect(after).toContain('DTSTART;TZID=America/New_York:20270303T110000')
    expect(after).toContain('DTEND;TZID=America/New_York:20270303T130000')
  })

  it('macht einen Termin ganztägig und gibt ihm wieder eine Uhrzeit', async () => {
    const allDay = await call<Item>(
      'modifyItem',
      ref('termin'),
      { isAllDay: true, startMs: await localMidnight(3, 4), endMs: await localMidnight(3, 5) },
      'all',
    )
    expect(allDay).toMatchObject({ isAllDay: true, startMs: await localMidnight(3, 4) })
    expect(await stored('termin')).toContain('DTSTART;VALUE=DATE:20270304')
    expect(await stored('termin')).toContain('DTEND;VALUE=DATE:20270305')

    const timed = await call<Item>(
      'modifyItem',
      ref('termin'),
      { isAllDay: false, startMs: utc(3, 4, 9), endMs: utc(3, 4, 10) },
      'all',
    )
    expect(timed).toMatchObject({ isAllDay: false, startMs: utc(3, 4, 9), endMs: utc(3, 4, 10) })
  })

  it('setzt Ort, Beschreibung und Erinnerungen', async () => {
    const item = await call<Item>(
      'modifyItem',
      ref('termin'),
      {
        location: 'Saal',
        descriptionHtml: '<p>Mit <b>Nachdruck</b></p>',
        reminders: [{ minutesBefore: 30 }, { minutesBefore: 1440 }],
      },
      'all',
    )

    expect(item).toMatchObject({
      location: 'Saal',
      descriptionHtml: '<p>Mit <b>Nachdruck</b></p>',
      reminders: [{ minutesBefore: 30 }, { minutesBefore: 1440 }],
    })
    expect(item.descriptionText).toContain('Mit Nachdruck')
    // Thunderbird liest ALTREP, Outlook liest X-ALT-DESC, alle anderen den Text (V35)
    const unfolded = async () =>
      ((await client.storedIcs(calendarId, 'termin')) ?? '').replace(/\r?\n[ \t]/g, '')
    const formatted = await unfolded()
    expect(formatted).toMatch(/^DESCRIPTION;ALTREP="data:text\/html,[^"]+":Mit Nachdruck/m)
    expect(formatted).toMatch(/^X-ALT-DESC;FMTTYPE=text\/html:<p>Mit <b>Nachdruck<\/b><\/p>$/m)

    const plain = await call<Item>(
      'modifyItem',
      ref('termin'),
      { descriptionText: 'Nur Text' },
      'all',
    )
    expect(plain.descriptionText).toBe('Nur Text')
    const unformatted = await unfolded()
    expect(unformatted).toMatch(/^DESCRIPTION:Nur Text$/m)
    expect(unformatted).not.toContain('X-ALT-DESC')
    expect(unformatted).not.toContain('ALTREP')

    const cleared = await call<Item>(
      'modifyItem',
      ref('termin'),
      { location: '', descriptionText: '', reminders: [] },
      'all',
    )
    expect(cleared).toMatchObject({ location: '', descriptionText: '', reminders: [] })
  })

  it('erledigt eine Aufgabe und nimmt ihr das Datum', async () => {
    const done = await call<Item>('modifyItem', ref('aufgabe'), { isCompleted: true }, 'all')
    expect(done).toMatchObject({ isCompleted: true, percentComplete: 100 })

    const open = await call<Item>(
      'modifyItem',
      ref('aufgabe'),
      { isCompleted: false, percentComplete: 20, startMs: null, endMs: null },
      'all',
    )
    expect(open).toMatchObject({
      isCompleted: false,
      percentComplete: 20,
      startMs: null,
      endMs: null,
    })
  })

  it('setzt und leert «wartet auf …» als eigene Angabe an der Aufgabe (V172)', async () => {
    const waiting = encodeURIComponent('{"to":["rita@example.org"],"sinceMs":1,"form":"ics"}')

    const set = await call<{ waiting: string }>(
      'modifyItem',
      ref('nur-faellig'),
      { waiting },
      'all',
    )
    expect(set.waiting).toBe(waiting)
    // Die lange Zeile ist in der Datei umbrochen
    const unfolded = (await stored('nur-faellig')).join('\n').replace(/\n /g, '')
    expect(unfolded.split('\n')).toContain(`X-LINUS-WAITING:${waiting}`)

    const cleared = await call<{ waiting: string }>(
      'modifyItem',
      ref('nur-faellig'),
      { waiting: '' },
      'all',
    )
    expect(cleared.waiting).toBe('')
    expect((await stored('nur-faellig')).join('\n')).not.toContain('X-LINUS-WAITING')
  })

  it('verschiebt eine Aufgabe, die nur ein Fälligkeitsdatum hat, ohne ihr einen Beginn zu geben', async () => {
    const day = await localMidnight(3, 20)

    const item = await call<Item>(
      'modifyItem',
      ref('nur-faellig'),
      { startMs: day, endMs: day },
      'all',
    )

    expect(item).toMatchObject({ isAllDay: true, startMs: day, endMs: day })
    const after = await stored('nur-faellig')
    expect(after).toContain('DUE;VALUE=DATE:20270320')
    expect(after.some((line) => line.startsWith('DTSTART'))).toBe(false)
  })
})

describe('calendarData: Serien', () => {
  const range = [utc(3, 8), utc(3, 13)] as const

  it('ändert nur dieses Vorkommen', async () => {
    const [, second] = await read(...range)

    const changed = await call<Item>(
      'modifyItem',
      ref('serie', second?.recurrenceId),
      { startMs: utc(3, 9, 13), endMs: utc(3, 9, 14), title: 'Ausnahme' },
      'this',
    )

    expect(changed).toMatchObject({ title: 'Ausnahme', startMs: utc(3, 9, 13), isSeries: true })
    expect((await read(...range)).map(({ title, startMs }) => [title, startMs])).toEqual([
      ['Serie', utc(3, 8, 8)],
      ['Ausnahme', utc(3, 9, 13)],
      ['Serie', utc(3, 10, 8)],
      ['Serie', utc(3, 11, 8)],
    ])
  })

  it('ändert alle Vorkommen um denselben Schritt, die Ausnahme bleibt', async () => {
    const third = (await read(...range))[2]

    await call<Item>(
      'modifyItem',
      ref('serie', third?.recurrenceId),
      { startMs: utc(3, 10, 9), endMs: utc(3, 10, 10), title: 'Serie später' },
      'all',
    )

    const after = await read(...range)
    expect(after.map(({ title, startMs }) => [title, startMs])).toEqual([
      ['Serie später', utc(3, 8, 9)],
      ['Ausnahme', utc(3, 9, 13)],
      ['Serie später', utc(3, 10, 9)],
      ['Serie später', utc(3, 11, 9)],
    ])
    expect(after.map(({ endMs, startMs }) => (endMs ?? 0) - (startMs ?? 0))).toEqual([
      HOUR,
      HOUR,
      HOUR,
      HOUR,
    ])
  })

  it('ändert nicht die ganze Serie, wenn «nur dieses» ohne Vorkommen verlangt wird', async () => {
    expect(await failure('modifyItem', ref('serie'), { title: 'x' }, 'this')).toMatch(
      /^invalid-item/,
    )
    expect(await failure('deleteItem', ref('serie'), 'this')).toMatch(/^invalid-item/)
    expect((await read(...range)).map(({ title }) => title)).not.toContain('x')
  })

  it('lehnt ein Vorkommen ab, das es in der Serie nicht gibt', async () => {
    expect(
      await failure('modifyItem', ref('serie', '20270420T080000Z'), { title: 'x' }, 'this'),
    ).toMatch(/^item-not-found/)
  })

  it('löscht nur dieses Vorkommen oder die ganze Serie', async () => {
    const days = [utc(3, 15), utc(3, 19)] as const
    const [first] = await read(...days)

    await call('deleteItem', ref('serie-loeschen', first?.recurrenceId), 'this')
    expect((await read(...days)).map(({ startMs }) => startMs)).toEqual([
      utc(3, 16, 8),
      utc(3, 17, 8),
    ])

    const [next] = await read(...days)
    await call('deleteItem', ref('serie-loeschen', next?.recurrenceId), 'all')
    expect(await read(...days)).toEqual([])
    expect(await client.storedIcs(calendarId, 'serie-loeschen')).toBeNull()
  })
})

describe('calendarData: anlegen und löschen', () => {
  it('legt einen Termin an und löscht ihn wieder', async () => {
    const created = await call<Item>('addItem', {
      calendarId,
      type: 'event',
      title: 'Neuer Termin',
      startMs: utc(4, 6, 12),
      endMs: utc(4, 6, 13),
      location: 'Büro',
      reminders: [{ minutesBefore: 15 }],
    })

    expect(created).toMatchObject({
      calendarId,
      type: 'event',
      title: 'Neuer Termin',
      startMs: utc(4, 6, 12),
      endMs: utc(4, 6, 13),
      isAllDay: false,
      location: 'Büro',
      reminders: [{ minutesBefore: 15 }],
      isReadOnly: false,
    })
    expect(created.id).toBeTruthy()
    expect((await read(utc(4, 6), utc(4, 7))).map(({ id }) => id)).toEqual([created.id])

    await call('deleteItem', ref(created.id), 'all')
    expect(await read(utc(4, 6), utc(4, 7))).toEqual([])
  })

  it('legt einen ganztägigen Termin an', async () => {
    const created = await call<Item>('addItem', {
      calendarId,
      type: 'event',
      title: 'Ganzer Tag',
      isAllDay: true,
      startMs: await localMidnight(4, 8),
      endMs: await localMidnight(4, 9),
    })

    expect(created).toMatchObject({ isAllDay: true, startMs: await localMidnight(4, 8) })
    expect(await stored(created.id)).toContain('DTSTART;VALUE=DATE:20270408')
  })

  it('legt eine ungeplante Aufgabe an', async () => {
    const created = await call<Item>('addItem', { calendarId, type: 'task', title: 'Irgendwann' })

    expect(created).toMatchObject({ type: 'task', title: 'Irgendwann', startMs: null, endMs: null })
  })

  it('lehnt einen Termin ohne Beginn und unbekannte Felder ab', async () => {
    expect(await failure('addItem', { calendarId, type: 'event', title: 'Ohne Zeit' })).toMatch(
      /^invalid-item/,
    )
    expect(await failure('modifyItem', ref('termin'), { titel: 'Tippfehler' }, 'all')).toMatch(
      /^invalid-item/,
    )
    expect(
      await failure('modifyItem', ref('termin'), { startMs: utc(3, 4, 9), endMs: 0 }, 'all'),
    ).toMatch(/^invalid-item/)
  })
})

describe('calendarData: Fehler beim Schreiben', () => {
  it('meldet einen schreibgeschützten Kalender, ohne etwas zu ändern', async () => {
    const protectedRef = { calendarId: protectedId, id: 'geschuetzt', recurrenceId: null }

    expect(await failure('modifyItem', protectedRef, { title: 'x' }, 'all')).toMatch(
      /^calendar-read-only/,
    )
    expect(await failure('deleteItem', protectedRef, 'all')).toMatch(/^calendar-read-only/)
    expect(
      await failure('addItem', {
        calendarId: protectedId,
        type: 'event',
        title: 'x',
        startMs: 0,
        endMs: 1,
      }),
    ).toMatch(/^calendar-read-only/)
    expect(await client.storedIcs(protectedId, 'geschuetzt')).toContain('SUMMARY:Geschützt')
  })

  it('meldet einen Eintrag oder Kalender, den es nicht mehr gibt', async () => {
    expect(await failure('modifyItem', ref('gibt-es-nicht'), { title: 'x' }, 'all')).toMatch(
      /^item-not-found/,
    )
    expect(
      await failure('deleteItem', { calendarId: 'unbekannt', id: 'x', recurrenceId: null }, 'all'),
    ).toMatch(/^calendar-not-found/)
  })
})
