// Was das seitliche Feld über das Ziehen hinaus schreibt: Wiederholung, Teilnehmer, ein anderer
// Kalender, die andere Art, und das Zurückholen eines gelöschten Eintrags.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { CalendarItems, Item } from '../../src/core/calendar/types'
import { ics } from '../support/ics'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

const MINUTE = 60_000
const utc = (month: number, day: number, hour = 0, minute = 0) =>
  Date.UTC(2027, month - 1, day, hour, minute)

// Alles erfunden. Das Testkonto des Profils ist ben.muster@example.com.
const ENTRIES = ics(
  `BEGIN:VEVENT
   UID:woechentlich
   SUMMARY:Wöchentlich
   DTSTART;TZID=Europe/Zurich:20270405T090000
   DTEND;TZID=Europe/Zurich:20270405T100000
   RRULE:FREQ=WEEKLY;UNTIL=20270426T070000Z;BYDAY=MO
   END:VEVENT`,
  `BEGIN:VEVENT
   UID:eigene-regel
   SUMMARY:Eigene Regel
   DTSTART;TZID=Europe/Zurich:20270406T090000
   DTEND;TZID=Europe/Zurich:20270406T100000
   RRULE:FREQ=MONTHLY;BYDAY=2TU
   END:VEVENT`,
  `BEGIN:VEVENT
   UID:gezaehlt
   SUMMARY:Gezählt
   DTSTART;TZID=Europe/Zurich:20270407T090000
   DTEND;TZID=Europe/Zurich:20270407T100000
   RRULE:FREQ=DAILY;COUNT=3
   END:VEVENT`,
  `BEGIN:VEVENT
   UID:wiederholen
   SUMMARY:Wiederholen
   DTSTART:20270503T100000Z
   DTEND:20270503T110000Z
   END:VEVENT`,
  // Regeln, die der Dialog «Wiederholung» abbildet (K8.5); der 6. September 2027 ist ein Montag
  `BEGIN:VEVENT
   UID:tage
   SUMMARY:Tage
   DTSTART:20270906T100000Z
   DTEND:20270906T110000Z
   RRULE:FREQ=WEEKLY;INTERVAL=2;COUNT=6;BYDAY=MO,WE,FR
   END:VEVENT`,
  `BEGIN:VEVENT
   UID:zweiter-dienstag
   SUMMARY:Zweiter Dienstag
   DTSTART:20270914T100000Z
   DTEND:20270914T110000Z
   RRULE:FREQ=MONTHLY;BYDAY=2TU
   END:VEVENT`,
  `BEGIN:VEVENT
   UID:letzter-montag
   SUMMARY:Letzter Montag im September
   DTSTART:20270927T100000Z
   DTEND:20270927T110000Z
   RRULE:FREQ=YEARLY;BYMONTH=9;BYDAY=-1MO
   END:VEVENT`,
  `BEGIN:VEVENT
   UID:regel
   SUMMARY:Regel
   DTSTART:20270906T120000Z
   DTEND:20270906T130000Z
   END:VEVENT`,
  `BEGIN:VEVENT
   UID:gaeste
   SUMMARY:Gäste
   DTSTART:20270607T100000Z
   DTEND:20270607T110000Z
   ORGANIZER;CN=Ben Muster:mailto:ben.muster@example.com
   ATTENDEE;CN=Anna Beispiel;PARTSTAT=ACCEPTED;X-EIGEN=1:mailto:anna@example.com
   ATTENDEE;CN=Cara Probe;PARTSTAT=NEEDS-ACTION:mailto:cara@example.com
   END:VEVENT`,
  `BEGIN:VEVENT
   UID:einladen
   SUMMARY:Einladen
   DTSTART:20270608T100000Z
   DTEND:20270608T110000Z
   END:VEVENT`,
  `BEGIN:VEVENT
   UID:umziehen
   SUMMARY:Umziehen
   DTSTART:20270614T100000Z
   DTEND:20270614T110000Z
   LOCATION:Zimmer 5
   X-FREMD:zieht mit
   BEGIN:VALARM
   ACTION:DISPLAY
   TRIGGER:-PT15M
   DESCRIPTION:Erinnerung
   END:VALARM
   END:VEVENT`,
  `BEGIN:VTODO
   UID:wird-termin
   SUMMARY:Wird Termin
   DTSTART:20270615T080000Z
   DUE:20270615T084500Z
   DESCRIPTION:Notiz
   END:VTODO`,
  `BEGIN:VEVENT
   UID:loeschen
   SUMMARY:Löschen
   DTSTART:20270621T100000Z
   DTEND:20270621T110000Z
   CATEGORIES:Projekt
   X-FREMD:kommt zurück
   END:VEVENT`,
  `BEGIN:VEVENT
   UID:serie-loeschen
   SUMMARY:Serie
   DTSTART:20270628T100000Z
   DTEND:20270628T110000Z
   RRULE:FREQ=DAILY;COUNT=3
   END:VEVENT`,
)

let thunderbird: RunningThunderbird
let client: CalendarClient
let calendarId: string
let targetId: string
let protectedId: string

const call = <T>(name: string, ...args: unknown[]) =>
  client.api<T>(`${name}(${args.map((arg) => JSON.stringify(arg)).join(', ')})`)
const failure = (name: string, ...args: unknown[]) =>
  call(name, ...args).then(
    () => 'kein Fehler',
    (error: Error) => /Fehler in der Seite: (.*)/s.exec(error.message)?.[1] ?? error.message,
  )
const ref = (id: string, recurrenceId: string | null = null, inCalendar = calendarId) => ({
  calendarId: inCalendar,
  id,
  recurrenceId,
})
const read = async (startMs: number, endMs: number, inCalendar = calendarId) =>
  (
    (await call<CalendarItems[]>('getItems', startMs, endMs)).find(
      (result) => result.calendarId === inCalendar,
    )?.items ?? []
  ).toSorted((a, b) => (a.startMs ?? 0) - (b.startMs ?? 0))
/** Die Vorkommen eines Eintrags im Zeitraum */
const all = async (id: string, startMs: number, endMs: number) =>
  (await read(startMs, endMs)).filter((entry) => entry.id === id)
const one = async (id: string, startMs: number, endMs: number) => (await all(id, startMs, endMs))[0]
const localMidnight = (month: number, day: number) =>
  client.page<number>(`return new content.Date(2027, ${month - 1}, ${day}).getTime()`)
const stored = async (id: string, inCalendar = calendarId) =>
  ((await client.storedIcs(inCalendar, id)) ?? '')
    // Lange Zeilen sind umbrochen; die Fortsetzung beginnt mit einem Leerzeichen
    .replace(/\r?\n[ \t]/g, '')
    .split(/\r?\n/)
    .filter((line) => line && !/^(LAST-MODIFIED|DTSTAMP|SEQUENCE|X-MOZ-GENERATION)[:;]/.test(line))
const titlesAndStarts = (items: Item[]) => items.map(({ title, startMs }) => [title, startMs])

beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new CalendarClient(thunderbird)
  await client.openCalendarTab()
  await client.catchInvitations()
  calendarId = await client.createCalendar('Feld')
  await client.addIcs(calendarId, ENTRIES)
  targetId = await client.createCalendar('Ziel')
  protectedId = await client.createCalendar('Nur lesen')
  await client.setCalendarReadOnly(protectedId, true)
})
afterAll(async () => {
  await thunderbird?.stop()
})

describe('calendarData: Wiederholung', () => {
  const may = [utc(5, 1), utc(6, 5)] as const

  it('liest einfache Regeln samt «bis» und nennt alle anderen «custom»', async () => {
    const april = await read(utc(4, 5), utc(4, 8))
    const repeats = Object.fromEntries(
      april.map(({ id, repeat, repeatUntilMs }) => [id, [repeat, repeatUntilMs]]),
    )

    expect(repeats).toEqual({
      woechentlich: ['weekly', await localMidnight(4, 26)],
      'eigene-regel': ['custom', null],
      gezaehlt: ['custom', null],
    })
    expect(await one('wiederholen', ...may)).toMatchObject({ repeat: 'none', repeatUntilMs: null })
  })

  it('macht aus einem Termin eine Serie bis zu einem Tag', async () => {
    const changed = await call<Item>(
      'modifyItem',
      ref('wiederholen'),
      { repeat: 'biweekly', repeatUntilMs: await localMidnight(5, 31) },
      'all',
    )

    expect(changed).toMatchObject({ repeat: 'biweekly', isSeries: true })
    const series = await all('wiederholen', ...may)
    expect(series.map(({ startMs }) => startMs)).toEqual([
      utc(5, 3, 10),
      utc(5, 17, 10),
      utc(5, 31, 10),
    ])
    expect(series[1]).toMatchObject({
      repeat: 'biweekly',
      repeatUntilMs: await localMidnight(5, 31),
    })
  })

  it('ändert die Regel über ein Vorkommen; dessen Ausnahme bleibt', async () => {
    const [first, second] = await all('wiederholen', ...may)
    await call(
      'modifyItem',
      ref('wiederholen', second?.recurrenceId),
      { title: 'Ausnahme' },
      'this',
    )

    await call('modifyItem', ref('wiederholen', first?.recurrenceId), { repeat: 'weekly' }, 'all')

    expect(titlesAndStarts(await all('wiederholen', ...may))).toEqual([
      ['Wiederholen', utc(5, 3, 10)],
      ['Wiederholen', utc(5, 10, 10)],
      ['Ausnahme', utc(5, 17, 10)],
      ['Wiederholen', utc(5, 24, 10)],
      ['Wiederholen', utc(5, 31, 10)],
    ])
  })

  it('nimmt das «bis» und danach die Wiederholung weg', async () => {
    const endless = await call<Item>(
      'modifyItem',
      ref('wiederholen'),
      { repeatUntilMs: null },
      'all',
    )
    expect(endless).toMatchObject({ repeat: 'weekly', repeatUntilMs: null })
    expect((await read(utc(6, 5), utc(6, 13))).map(({ id }) => id)).toContain('wiederholen')

    const single = await call<Item>('modifyItem', ref('wiederholen'), { repeat: 'none' }, 'all')

    expect(single).toMatchObject({ repeat: 'none', isSeries: false })
    expect(titlesAndStarts(await all('wiederholen', ...may))).toEqual([
      ['Wiederholen', utc(5, 3, 10)],
    ])
  })

  it('lehnt die Wiederholung für ein einzelnes Vorkommen ab; eigene Regeln bleiben stehen', async () => {
    const occurrence = await one('woechentlich', utc(4, 5), utc(4, 6))

    expect(
      await failure(
        'modifyItem',
        ref('woechentlich', occurrence?.recurrenceId),
        { repeat: 'daily' },
        'this',
      ),
    ).toMatch(/^invalid-item/)
    expect(await failure('modifyItem', ref('wiederholen'), { repeat: 'custom' }, 'all')).toMatch(
      /^invalid-item/,
    )
    await call('modifyItem', ref('eigene-regel'), { title: 'Eigene Regel, neu' }, 'all')
    expect(await stored('eigene-regel')).toContain('RRULE:FREQ=MONTHLY;BYDAY=2TU')
  })

  describe('eigene Regel aus dem Dialog (K8.5)', () => {
    const autumn = [utc(9, 1), utc(12, 1)] as const
    const never = { kind: 'never' }
    const rule = (fields: object) => ({
      frequency: 'weekly',
      interval: 1,
      weekdays: [],
      weekdayPosition: null,
      end: never,
      ...fields,
    })
    const rrule = async (id: string) =>
      (await stored(id))
        .find((line) => line.startsWith('RRULE:'))
        ?.slice(6)
        .split(';')
        .toSorted()
    const startsOf = async (id: string) => (await all(id, ...autumn)).map(({ startMs }) => startMs)

    it('liest Takt, Wochentage, n-ten Wochentag und Ende; anderes bleibt ohne Regel', async () => {
      const rules = async (id: string, startMs: number, endMs: number) => {
        const found = await one(id, startMs, endMs)
        return [found?.repeat, found?.repeatRule]
      }

      expect(await rules('tage', ...autumn)).toEqual([
        'custom',
        rule({ interval: 2, weekdays: [1, 3, 5], end: { kind: 'count', count: 6 } }),
      ])
      expect(await rules('zweiter-dienstag', ...autumn)).toEqual([
        'custom',
        rule({ frequency: 'monthly', weekdayPosition: 2 }),
      ])
      expect(await rules('letzter-montag', ...autumn)).toEqual([
        'custom',
        rule({ frequency: 'yearly', weekdayPosition: -1 }),
      ])
      expect(await rules('woechentlich', utc(4, 5), utc(4, 6))).toEqual([
        'weekly',
        rule({ end: { kind: 'until', untilMs: await localMidnight(4, 26) } }),
      ])
      expect(await rules('gezaehlt', utc(4, 7), utc(4, 8))).toEqual([
        'custom',
        rule({ frequency: 'daily', end: { kind: 'count', count: 3 } }),
      ])
      // «Am zweiten Dienstag», der Beginn liegt aber auf dem ersten: Das bildet der Dialog nicht ab
      expect(await rules('eigene-regel', utc(4, 6), utc(4, 7))).toEqual(['custom', null])
      expect(await rules('regel', ...autumn)).toEqual(['none', null])
    })

    it('schreibt Takt, Wochentage und Anzahl', async () => {
      const value = rule({ interval: 2, weekdays: [1, 3], end: { kind: 'count', count: 4 } })

      const changed = await call<Item>('modifyItem', ref('regel'), { repeatRule: value }, 'all')

      expect(changed).toMatchObject({ repeat: 'custom', isSeries: true, repeatRule: value })
      expect(await rrule('regel')).toEqual(['BYDAY=MO,WE', 'COUNT=4', 'FREQ=WEEKLY', 'INTERVAL=2'])
      expect(await startsOf('regel')).toEqual([
        utc(9, 6, 12),
        utc(9, 8, 12),
        utc(9, 20, 12),
        utc(9, 22, 12),
      ])
    })

    it('schreibt «am ersten Montag» bis zu einem Tag', async () => {
      const untilMs = await localMidnight(11, 30)
      const value = rule({
        frequency: 'monthly',
        weekdayPosition: 1,
        end: { kind: 'until', untilMs },
      })

      const changed = await call<Item>('modifyItem', ref('regel'), { repeatRule: value }, 'all')

      expect(changed).toMatchObject({ repeat: 'custom', repeatRule: value })
      expect((await rrule('regel'))?.filter((part) => !part.startsWith('UNTIL='))).toEqual([
        'BYDAY=1MO',
        'FREQ=MONTHLY',
      ])
      expect(await startsOf('regel')).toEqual([utc(9, 6, 12), utc(10, 4, 12), utc(11, 1, 12)])
    })

    it('schreibt die jährliche Regel samt Monat und eine schlichte Regel als Vorgabe', async () => {
      const yearly = rule({ frequency: 'yearly', weekdayPosition: 1 })
      await call('modifyItem', ref('regel'), { repeatRule: yearly }, 'all')
      expect(await rrule('regel')).toEqual(['BYDAY=1MO', 'BYMONTH=9', 'FREQ=YEARLY'])
      expect((await one('regel', ...autumn))?.repeatRule).toEqual(yearly)

      const plain = await call<Item>(
        'modifyItem',
        ref('regel'),
        { repeatRule: rule({ interval: 2 }) },
        'all',
      )
      expect(plain).toMatchObject({ repeat: 'biweekly', repeatRule: rule({ interval: 2 }) })
      expect(await rrule('regel')).toEqual(['FREQ=WEEKLY', 'INTERVAL=2'])
    })

    it('lehnt eine ungültige Regel ab und nimmt die Wiederholung mit `null` weg', async () => {
      const broken = [
        rule({ interval: 0 }),
        rule({ frequency: 'hourly' }),
        rule({ weekdays: [7] }),
        rule({ weekdayPosition: 5 }),
        rule({ end: { kind: 'count', count: 0 } }),
      ]
      for (const repeatRule of broken) {
        expect(await failure('modifyItem', ref('regel'), { repeatRule }, 'all')).toMatch(
          /^invalid-item/,
        )
      }

      const single = await call<Item>('modifyItem', ref('regel'), { repeatRule: null }, 'all')

      expect(single).toMatchObject({ repeat: 'none', isSeries: false, repeatRule: null })
      expect(await rrule('regel')).toBeUndefined()
      expect(await startsOf('regel')).toEqual([utc(9, 6, 12)])
    })

    it('legt eine Serie mit eigener Regel an', async () => {
      const value = rule({ frequency: 'daily', interval: 3, end: { kind: 'count', count: 3 } })

      const added = await call<Item>('addItem', {
        calendarId,
        type: 'event',
        title: 'Alle drei Tage',
        startMs: utc(9, 2, 8),
        endMs: utc(9, 2, 9),
        repeatRule: value,
      })

      expect(added).toMatchObject({ repeat: 'custom', isSeries: true, repeatRule: value })
      expect((await all(added.id, ...autumn)).map(({ startMs }) => startMs)).toEqual([
        utc(9, 2, 8),
        utc(9, 5, 8),
        utc(9, 8, 8),
      ])
    })
  })

  it('legt eine Serie an', async () => {
    const added = await call<Item>('addItem', {
      calendarId,
      type: 'event',
      title: 'Neu täglich',
      startMs: utc(7, 5, 8),
      endMs: utc(7, 5, 9),
      repeat: 'daily',
      repeatUntilMs: await localMidnight(7, 7),
    })

    expect(added).toMatchObject({ repeat: 'daily', isSeries: true })
    expect((await all(added.id, utc(7, 1), utc(7, 20))).map(({ startMs }) => startMs)).toEqual([
      utc(7, 5, 8),
      utc(7, 6, 8),
      utc(7, 7, 8),
    ])
  })
})

describe('calendarData: Teilnehmer', () => {
  const anna = { name: 'Anna Beispiel', email: 'anna@example.com', status: 'accepted' }
  const dora = { name: '', email: 'Dora@example.com', status: 'pending' }
  const ben = { name: 'Ben Muster', email: 'ben.muster@example.com', status: 'accepted' }

  it('fügt hinzu und entfernt; wer bleibt, behält Stand und unbekannte Angaben', async () => {
    const changed = await call<Item>(
      'modifyItem',
      ref('gaeste'),
      { attendees: [anna, dora] },
      'all',
    )

    expect(changed.attendees.toSorted((a, b) => a.email.localeCompare(b.email))).toEqual([
      { name: 'Anna Beispiel', email: 'anna@example.com', status: 'accepted' },
      { name: '', email: 'dora@example.com', status: 'pending' },
    ])
    const lines = await stored('gaeste')
    expect(lines).toContain(
      'ATTENDEE;CN=Anna Beispiel;PARTSTAT=ACCEPTED;X-EIGEN=1:mailto:anna@example.com',
    )
    expect(lines.filter((line) => line.includes('cara@example.com'))).toEqual([])
    expect(lines.find((line) => line.endsWith(':mailto:dora@example.com'))).toMatch(
      /^ATTENDEE;.*PARTSTAT=NEEDS-ACTION/,
    )
    expect(lines).toContain('ORGANIZER;CN=Ben Muster:mailto:ben.muster@example.com')
    expect(await client.sentInvitations()).toEqual([])
  })

  it('macht den Benutzer zum Organisator, wenn er als Erster jemanden einlädt', async () => {
    const changed = await call<Item>(
      'modifyItem',
      ref('einladen'),
      { attendees: [dora] },
      'all',
      true,
    )

    expect(changed).toMatchObject({ isOrganizer: true })
    expect((await stored('einladen')).find((line) => line.startsWith('ORGANIZER'))).toMatch(
      /:mailto:ben\.muster@example\.com$/,
    )
    expect(await client.sentInvitations()).toMatchObject([
      { method: 'REQUEST', to: ['mailto:dora@example.com'], title: 'Einladen' },
    ])
  })

  it('lädt beim Anlegen ein und lässt den Organisator auf der Liste stehen', async () => {
    const added = await call<Item>(
      'addItem',
      {
        calendarId,
        type: 'event',
        title: 'Neu mit Gästen',
        startMs: utc(6, 9, 10),
        endMs: utc(6, 9, 11),
        attendees: [dora],
      },
      true,
    )

    expect(added).toMatchObject({ isOrganizer: true })
    expect(await client.sentInvitations()).toMatchObject([
      { method: 'REQUEST', to: ['mailto:dora@example.com'], title: 'Neu mit Gästen' },
    ])

    const kept = await call<Item>(
      'modifyItem',
      ref(added.id),
      { attendees: [ben, dora, anna] },
      'all',
    )
    expect(kept.attendees.map(({ email }) => email).toSorted()).toEqual([
      'anna@example.com',
      'ben.muster@example.com',
      'dora@example.com',
    ])
  })
})

describe('calendarData: anderer Kalender, andere Art', () => {
  it('zieht einen Termin samt unbekannten Angaben in einen anderen Kalender', async () => {
    const moved = await call<Item>(
      'moveItem',
      ref('umziehen'),
      { calendarId: targetId },
      { title: 'Umgezogen' },
    )

    expect(moved).toMatchObject({
      calendarId: targetId,
      title: 'Umgezogen',
      startMs: utc(6, 14, 10),
    })
    const lines = await stored('umziehen', targetId)
    expect(lines).toEqual(expect.arrayContaining(['X-FREMD:zieht mit', 'TRIGGER:-PT15M']))
    expect(await client.storedIcs(calendarId, 'umziehen')).toBeNull()
  })

  it('macht aus einer Aufgabe einen Termin; Zeit, Dauer und Notiz bleiben', async () => {
    const event = await call<Item>('moveItem', ref('wird-termin'), { type: 'event' }, {})

    expect(event).toMatchObject({
      calendarId,
      type: 'event',
      title: 'Wird Termin',
      startMs: utc(6, 15, 8),
      endMs: utc(6, 15, 8) + 45 * MINUTE,
      descriptionText: 'Notiz',
    })
    expect(await client.storedIcs(calendarId, 'wird-termin')).toBeNull()
    expect((await stored(event.id)).filter((line) => line.startsWith('DESCRIPTION'))).toEqual([
      'DESCRIPTION:Notiz',
    ])
  })

  it('macht aus einem Termin eine Aufgabe; Ort, Erinnerung und Serie bleiben', async () => {
    const task = await call<Item>(
      'moveItem',
      ref('umziehen', null, targetId),
      { type: 'task' },
      { repeat: 'weekly' },
    )

    expect(task).toMatchObject({
      calendarId: targetId,
      type: 'task',
      title: 'Umgezogen',
      startMs: utc(6, 14, 10),
      endMs: utc(6, 14, 11),
      location: 'Zimmer 5',
      reminders: [{ minutesBefore: 15 }],
      repeat: 'weekly',
    })
    expect(await client.storedIcs(targetId, 'umziehen')).toBeNull()

    const back = await call<Item>('moveItem', ref(task.id, null, targetId), { type: 'event' }, {})
    expect(back).toMatchObject({ type: 'event', repeat: 'weekly', location: 'Zimmer 5' })
  })

  it('lehnt einen schreibgeschützten Zielkalender ab; der Eintrag bleibt, wo er ist', async () => {
    expect(await failure('moveItem', ref('einladen'), { calendarId: protectedId }, {})).toMatch(
      /^calendar-read-only/,
    )
    expect(await client.storedIcs(calendarId, 'einladen')).not.toBeNull()
  })
})

describe('calendarData: zurückholen («Rückgängig»)', () => {
  it('stellt einen gelöschten Eintrag samt unbekannten Angaben wieder her', async () => {
    const before = await stored('loeschen')
    await call('deleteItem', ref('loeschen'), 'all')
    expect(await client.storedIcs(calendarId, 'loeschen')).toBeNull()

    const restored = await call<Item>('restoreItem', ref('loeschen'))

    expect(restored).toMatchObject({ id: 'loeschen', title: 'Löschen' })
    expect(await stored('loeschen')).toEqual(before)
    expect(before).toContain('X-FREMD:kommt zurück')
  })

  it('stellt ein gelöschtes Vorkommen einer Serie wieder her', async () => {
    const days = [utc(6, 28), utc(7, 2)] as const
    const [, second] = await all('serie-loeschen', ...days)
    await call('deleteItem', ref('serie-loeschen', second?.recurrenceId), 'this')
    expect(await all('serie-loeschen', ...days)).toHaveLength(2)

    await call('restoreItem', ref('serie-loeschen'))

    expect((await all('serie-loeschen', ...days)).map(({ startMs }) => startMs)).toEqual([
      utc(6, 28, 10),
      utc(6, 29, 10),
      utc(6, 30, 10),
    ])
  })

  it('holt einen umgezogenen Eintrag zurück und räumt den neuen weg', async () => {
    const before = await stored('einladen')
    const moved = await call<Item>('moveItem', ref('einladen'), { calendarId: targetId }, {})

    await call('restoreItem', ref('einladen'), ref(moved.id, null, targetId))

    expect(await stored('einladen')).toEqual(before)
    expect(await client.storedIcs(targetId, moved.id)).toBeNull()
  })

  it('meldet, wenn es nichts zurückzuholen gibt', async () => {
    expect(await failure('restoreItem', ref('nie-gesehen'))).toMatch(/^item-not-found/)
  })
})
