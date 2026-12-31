// Eine ganze Serie an einem ihrer Vorkommen verschieben: über die Umstellung auf Sommerzeit
// (28. März 2027) hinweg und zusammen mit dem Umzug in einen anderen Kalender.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { CalendarItems, Item, ItemChanges } from '../../src/core/calendar/types'
import { undoChanges } from '../../src/core/write/question'
import { ics } from '../support/ics'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

const HOUR = 3_600_000
/** 9 Uhr in Zürich: bis zum 27. März 8 Uhr Weltzeit, danach 7 Uhr */
const nine = (day: number) => Date.UTC(2027, 2, day, day < 28 ? 8 : 7)

const daily = (uid: string, start: string, end: string, count: number) =>
  `BEGIN:VEVENT
   UID:${uid}
   SUMMARY:${uid}
   DTSTART;${start}
   DTEND;${end}
   RRULE:FREQ=DAILY;COUNT=${count}
   END:VEVENT`
const timed = (uid: string, day: number, count: number) =>
  daily(
    uid,
    `TZID=Europe/Zurich:202703${day}T090000`,
    `TZID=Europe/Zurich:202703${day}T100000`,
    count,
  )
/** Das Vorkommen vom Tag `day` um 9 Uhr, verlegt auf andere Stunden desselben Tages */
const exceptionOf = (uid: string, day: number, from: number, to: number) =>
  `BEGIN:VEVENT
   UID:${uid}
   SUMMARY:${uid}
   RECURRENCE-ID;TZID=Europe/Zurich:202703${day}T090000
   DTSTART;TZID=Europe/Zurich:202703${day}T${from}0000
   DTEND;TZID=Europe/Zurich:202703${day}T${to}0000
   END:VEVENT`

/** Was die Uhr in Zürich 2027 zeigt; Sommerzeit vom 28. März bis zum 31. Oktober */
const wall = (month: number, day: number, hour: number) => {
  const clock = Date.UTC(2027, month - 1, day, hour)
  const isSummer = clock >= Date.UTC(2027, 2, 28, 3) && clock < Date.UTC(2027, 9, 31, 3)
  return clock - (isSummer ? 2 : 1) * HOUR
}
/** Von 22 Uhr bis `end` Uhr am nächsten Morgen */
const night = (month: number, day: number, end = 6): [number, number] => [
  wall(month, day, 22),
  wall(month, day + 1, end),
]
const nightly = (uid: string, month: string, day: number, count: number) =>
  daily(
    uid,
    `TZID=Europe/Zurich:2027${month}${day}T220000`,
    `TZID=Europe/Zurich:2027${month}${day + 1}T060000`,
    count,
  )

let thunderbird: RunningThunderbird
let client: CalendarClient
let calendarId: string
let otherId: string

const call = <T>(name: string, ...args: unknown[]) =>
  client.api<T>(`${name}(${args.map((arg) => JSON.stringify(arg)).join(', ')})`)
async function read(id: string, inCalendar = calendarId): Promise<Item[]> {
  const from = Date.UTC(2027, 2, 1)
  const results = await call<CalendarItems[]>('getItems', from, Date.UTC(2027, 10, 20))
  return (results.find((result) => result.calendarId === inCalendar)?.items ?? [])
    .filter((item) => item.id === id)
    .toSorted((a, b) => (a.startMs ?? 0) - (b.startMs ?? 0))
}
const spans = (items: Item[]) => items.map(({ startMs, endMs }) => [startMs, endMs])
const refOf = ({ id, recurrenceId }: Item) => ({ calendarId, id, recurrenceId })
/** «Rückgängig», wie es die Oberfläche nach einer Änderung an allen Vorkommen aufträgt */
async function undo(before: Item, changes: ItemChanges, saved: Item): Promise<void> {
  const order = undoChanges(before, changes, saved, { scope: 'all' })
  await call('modifyItem', refOf(order.item), order.changes, order.options.scope)
}
const localMidnight = (day: number) =>
  client.page<number>(`return new content.Date(2027, 2, ${day}).getTime()`)

// Alles erfunden.
beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new CalendarClient(thunderbird)
  await client.openCalendarTab()
  calendarId = await client.createCalendar('Arbeit')
  otherId = await client.createCalendar('Privat')
  await client.addIcs(
    calendarId,
    ics(
      timed('zeit', 22, 6),
      daily('nacht', 'TZID=Europe/Zurich:20270325T220000', 'TZID=Europe/Zurich:20270326T060000', 3),
      daily('wache', 'TZID=Europe/Zurich:20270325T220000', 'TZID=Europe/Zurich:20270326T060000', 2),
      daily('titel', 'TZID=Europe/Zurich:20270325T220000', 'TZID=Europe/Zurich:20270326T060000', 3),
      daily('ganztags', 'VALUE=DATE:20270322', 'VALUE=DATE:20270323', 7),
      timed('umzug', 15, 3),
      timed('umwandeln', 15, 3),
      timed('ausnahme', 15, 3),
      exceptionOf('ausnahme', 16, 14, 17),
      timed('luecke', 26, 5).replace('RRULE', 'EXDATE;TZID=Europe/Zurich:20270329T090000\nRRULE'),
      exceptionOf('luecke', 30, 14, 15),
      timed('enddatum', 26, 4).replace('COUNT=4', 'UNTIL=20270329T070000Z'),
      nightly('fruehling', '03', 25, 3),
      nightly('herbst', '10', 28, 3),
      nightly('beginnt-fruehling', '03', 27, 3),
      nightly('beginnt-herbst', '10', 30, 3),
      timed('gekuerzt', 15, 3),
      exceptionOf('gekuerzt', 16, 14, 17),
      timed('auf-null', 15, 3),
      exceptionOf('auf-null', 16, 14, 17),
      // So speicherten frühere Versionen eine Ausnahme: in Weltzeit
      timed('weltzeit', 20, 8),
      exceptionOf('weltzeit', 26, 14, 15)
        .replace('TZID=Europe/Zurich:20270326T140000', 'VALUE=DATE-TIME:20270326T130000Z')
        .replace('TZID=Europe/Zurich:20270326T150000', 'VALUE=DATE-TIME:20270326T140000Z'),
      // 9 bis 10 Uhr in New York; dort beginnt die Sommerzeit am 14. März
      daily(
        'new-york',
        'TZID=America/New_York:20270311T090000',
        'TZID=America/New_York:20270311T100000',
        3,
      ),
    ),
  )
})
afterAll(async () => {
  await thunderbird?.stop()
})

describe('calendarData: ganze Serie an einem Vorkommen verschieben', () => {
  it('behält bei einem Tagesschritt über die Umstellung auf Sommerzeit die Uhrzeit', async () => {
    const last = (await read('zeit')).at(-1) as Item
    expect(last.startMs).toBe(nine(27))

    const changes = { startMs: nine(28), endMs: nine(28) + HOUR }
    await call('modifyItem', refOf(last), changes, 'all')

    expect(spans(await read('zeit'))).toEqual(
      [23, 24, 25, 26, 27, 28].map((day) => [nine(day), nine(day) + HOUR]),
    )
  })

  it('lässt das Ende in der Nacht der Umstellung stehen, wenn nur der Titel dieses Vorkommens ändert', async () => {
    const before = (await read('titel')).at(-1) as Item

    await call('modifyItem', refOf(before), { title: 'Neu' }, 'this')

    const after = (await read('titel')).at(-1) as Item
    expect(after.title).toBe('Neu')
    expect(spans([after])).toEqual(spans([before]))
  })

  it('behält Beginn und Ende, auch wenn ein Vorkommen über die Umstellung hinweg läuft', async () => {
    const ten = (day: number) => nine(day) + 13 * HOUR
    // Von 22 bis 6 Uhr: In der Nacht der Umstellung sind das nur 7 Stunden
    const nights = (days: number[]) =>
      days.map((day) => [ten(day), ten(day) + (day === 27 ? 7 : 8) * HOUR])
    const before = await read('nacht')
    expect(spans(before)).toEqual(nights([25, 26, 27]))

    const changes = { startMs: ten(28), endMs: ten(28) + 8 * HOUR }
    await call('modifyItem', refOf(before.at(-1) as Item), changes, 'all')

    expect(spans(await read('nacht'))).toEqual(nights([26, 27, 28]))
  })

  it('speichert die eingegebenen Uhrzeiten, wenn das Vorkommen in die Umstellung rückt', async () => {
    const [, before] = (await read('wache')) as [Item, Item]
    const ten = (day: number) => nine(day) + 13 * HOUR
    expect(before.startMs).toBe(ten(26))

    // 22 bis 6 Uhr in der Nacht der Umstellung
    const changes = { startMs: ten(27), endMs: ten(27) + 7 * HOUR }
    await call('modifyItem', refOf(before), changes, 'all')

    expect(spans(await read('wache'))).toEqual([
      [ten(26), ten(26) + 8 * HOUR],
      [ten(27), ten(27) + 7 * HOUR],
    ])
  })

  it('verschiebt Ganztägiges um ganze Tage', async () => {
    const last = (await read('ganztags')).at(-1) as Item
    const days = await Promise.all([23, 24, 25, 26, 27, 28, 29, 30].map(localMidnight))
    expect(last.startMs).toBe(days[5])

    await call('modifyItem', refOf(last), { startMs: days[6], endMs: days[7] }, 'all')

    const moved = await read('ganztags')
    expect(moved.map(({ startMs }) => startMs)).toEqual(days.slice(0, 7))
    expect(moved.map(({ endMs }) => endMs)).toEqual(days.slice(1))
  })

  it('verschiebt auch beim Umzug in einen anderen Kalender die ganze Serie', async () => {
    const last = (await read('umzug')).at(-1) as Item

    const changes = { startMs: nine(17) + HOUR, endMs: nine(17) + 2 * HOUR }
    await call('moveItem', refOf(last), { calendarId: otherId }, changes)

    expect(await read('umzug')).toEqual([])
    expect(spans(await read('umzug', otherId))).toEqual(
      [15, 16, 17].map((day) => [nine(day) + HOUR, nine(day) + 2 * HOUR]),
    )
  })

  it('verschiebt auch beim Umwandeln in eine Aufgabe die ganze Serie', async () => {
    const last = (await read('umwandeln')).at(-1) as Item

    const changes = { startMs: nine(17) + HOUR, endMs: nine(17) + 2 * HOUR }
    const task = await call<Item>('moveItem', refOf(last), { type: 'task' }, changes)

    expect(task).toMatchObject({ type: 'task', startMs: nine(15) + HOUR })
  })

  it('gibt der Serie den Schritt einer Ausnahme, nicht deren Dauer', async () => {
    const before = await read('ausnahme')
    const [, exception] = before as [Item, Item]
    expect(spans([exception])).toEqual([[nine(16) + 5 * HOUR, nine(16) + 8 * HOUR]])

    const changes = { startMs: nine(16) + 6 * HOUR, endMs: nine(16) + 9 * HOUR }
    const saved = await call<Item>('modifyItem', refOf(exception), changes, 'all')

    expect(spans([saved])).toEqual([[nine(15) + HOUR, nine(15) + 2 * HOUR]])
    expect(spans([(await read('ausnahme')).at(-1) as Item])).toEqual([
      [nine(17) + HOUR, nine(17) + 2 * HOUR],
    ])

    await undo(exception, changes, saved)
    expect(spans(await read('ausnahme'))).toEqual(spans(before))
  })
})

describe('calendarData: eine Ausnahme kürzen gilt für alle', () => {
  it.each([
    ['gekuerzt', 15, HOUR],
    ['auf-null', 16, 2 * HOUR],
  ])(
    'nimmt die neue Dauer, wenn von der Serie nichts übrig bliebe (%s), auch rückgängig',
    async (uid, end, length) => {
      const before = await read(uid)
      const exception = before[1] as Item

      const changes = { startMs: wall(3, 16, 14), endMs: wall(3, 16, end) }
      const saved = await call<Item>('modifyItem', refOf(exception), changes, 'all')
      expect(spans([saved])).toEqual([[nine(15), nine(15) + length]])

      await undo(exception, changes, saved)
      expect(spans(await read(uid))).toEqual(spans(before))
    },
  )
})

describe('calendarData: «Rückgängig» in anderen Zeitzonen', () => {
  it('trifft die Serie, wenn ihre Ausnahme in Weltzeit gespeichert ist', async () => {
    const before = await read('weltzeit')
    // Nur die Ausnahme überquert die Umstellung, der Beginn der Serie nicht
    const exception = before[6] as Item
    expect(exception).toMatchObject({ timezone: 'UTC', startMs: wall(3, 26, 14) })

    const changes = { startMs: wall(3, 29, 14), endMs: wall(3, 29, 15) }
    const saved = await call<Item>('modifyItem', refOf(exception), changes, 'all')
    expect(spans([saved])).toEqual([[wall(3, 23, 9), wall(3, 23, 10)]])

    await undo(exception, changes, saved)
    expect(spans(await read('weltzeit'))).toEqual(spans(before))
  })

  it('rechnet mit der Umstellung in der Zeitzone der Serie', async () => {
    const before = await read('new-york')
    const last = before.at(-1) as Item
    const start = Date.UTC(2027, 2, 14, 13)
    expect(last.startMs).toBe(start - 23 * HOUR)

    const changes = { startMs: start, endMs: start + HOUR }
    const saved = await call<Item>('modifyItem', refOf(last), changes, 'all')
    expect(spans([saved])).toEqual([[start - 47 * HOUR, start - 46 * HOUR]])

    await undo(last, changes, saved)
    expect(spans(await read('new-york'))).toEqual(spans(before))
  })
})

describe('calendarData: die Serie beginnt in der Nacht der Umstellung', () => {
  const move = async (uid: string, [startMs, endMs]: [number, number]) => {
    const first = (await read(uid))[0] as Item
    const changes = { startMs, endMs }
    const saved = await call<Item>('modifyItem', refOf(first), changes, 'all')
    return () => undo(first, changes, saved)
  }
  const nights = (month: number, from: number, end = 6) =>
    [from, from + 1, from + 2].map((day) => night(month, day, end))

  it.each([
    ['fruehling', 3, 25, 27],
    ['herbst', 10, 28, 30],
  ])(
    'lässt alle Nächte von 22 bis 6 Uhr dauern, hinein, zurück und hinaus (%s)',
    async (uid, month, from, to) => {
      expect(spans(await read(uid))).toEqual(nights(month, from))

      const undoMove = await move(uid, night(month, to))
      expect(spans(await read(uid))).toEqual(nights(month, to))
      await undoMove()
      expect(spans(await read(uid))).toEqual(nights(month, from))

      await move(uid, night(month, to))
      const undoOut = await move(uid, night(month, to + 1))
      expect(spans(await read(uid))).toEqual(nights(month, to + 1))
      await undoOut()
      expect(spans(await read(uid))).toEqual(nights(month, to))
    },
  )

  // Thunderbird zählt die verstrichene Zeit der ersten Nacht (7 oder 9 Stunden) für alle Nächte
  it.each([
    ['beginnt-fruehling', 3, 27, 5],
    ['beginnt-herbst', 10, 30, 7],
  ])(
    'behält beim Herausschieben die angezeigten Uhrzeiten, auch rückgängig (%s)',
    async (uid, month, from, end) => {
      expect(spans(await read(uid))).toEqual(nights(month, from, end))

      const undoMove = await move(uid, night(month, from + 1, end))
      expect(spans(await read(uid))).toEqual(nights(month, from + 1, end))

      await undoMove()
      expect(spans(await read(uid))).toEqual(nights(month, from, end))
    },
  )
})

describe('calendarData: der Beginn der Serie überquert die Umstellung', () => {
  const moveFirst = async (uid: string, day: number) => {
    const before = await read(uid)
    const first = before[0] as Item
    const changes = { startMs: nine(day), endMs: nine(day) + HOUR }
    const saved = await call<Item>('modifyItem', refOf(first), changes, 'all')
    return { before, undo: () => undo(first, changes, saved) }
  }
  const mornings = (days: number[]) => days.map((day) => [nine(day), nine(day) + HOUR])

  it('lässt Ausgelassenes ausgelassen und Ausnahmen an ihrem Platz, auch rückgängig', async () => {
    const exception = [nine(30) + 5 * HOUR, nine(30) + 6 * HOUR]
    const { before, undo } = await moveFirst('luecke', 29)
    // Der 29. ist ausgelassen, der 30. auf 14 Uhr verlegt
    expect(spans(before)).toEqual([...mornings([26, 27, 28]), exception])

    expect(spans(await read('luecke'))).toEqual([
      ...mornings([29, 30]),
      exception,
      ...mornings([31]),
    ])

    await undo()
    expect(spans(await read('luecke'))).toEqual(spans(before))
  })

  it('behält das letzte Vorkommen einer Serie mit Enddatum, auch rückgängig', async () => {
    const { before, undo } = await moveFirst('enddatum', 28)
    expect(spans(before)).toEqual(mornings([26, 27, 28, 29]))

    expect(spans(await read('enddatum'))).toEqual(mornings([28, 29, 30, 31]))

    await undo()
    expect(spans(await read('enddatum'))).toEqual(spans(before))
  })
})
