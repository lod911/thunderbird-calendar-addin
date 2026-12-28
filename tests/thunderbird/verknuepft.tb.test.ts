// Verknüpfte Termine im echten Thunderbird (K15.5): Kennung und Status am Termin, die Gruppe
// über alle Kalender finden, mehrere Termine auf einmal anlegen.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { CalendarItems, Item } from '../../src/core/calendar/types'
import { ics } from '../support/ics'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

const HOUR = 3_600_000
const utc = (month: number, day: number, hour = 0) => Date.UTC(2027, month - 1, day, hour)
const event = (uid: string, day: number, ...lines: string[]) =>
  `BEGIN:VEVENT
   UID:${uid}
   SUMMARY:${uid}
   DTSTART:202706${String(day).padStart(2, '0')}T080000Z
   DTEND:202706${String(day).padStart(2, '0')}T090000Z
   ${lines.join('\n')}
   END:VEVENT`

let thunderbird: RunningThunderbird
let client: CalendarClient
let calendarId: string
let otherId: string
let protectedId: string

const call = <T>(name: string, ...args: unknown[]) =>
  client.api<T>(`${name}(${args.map((arg) => JSON.stringify(arg)).join(', ')})`)
const failure = (name: string, ...args: unknown[]) =>
  call(name, ...args).then(
    () => 'kein Fehler',
    (error: Error) => /Fehler in der Seite: (.*)/s.exec(error.message)?.[1] ?? error.message,
  )
const linked = async (linkId: string) =>
  (await call<CalendarItems[]>('getLinked', linkId))
    .flatMap(({ items }) => items)
    .toSorted((a, b) => (a.startMs ?? 0) - (b.startMs ?? 0))
const draft = (day: number, fields: object = {}) => ({
  calendarId,
  type: 'event',
  title: 'Projektstart',
  startMs: utc(5, day, 9),
  endMs: utc(5, day, 9) + HOUR,
  ...fields,
})
const guests = [{ name: '', email: 'vera@example.com', status: 'pending' }]
const titlesInMay = async () =>
  (await call<CalendarItems[]>('getItems', utc(5, 1), utc(6, 1), [calendarId, otherId]))
    .flatMap(({ items }) => items)
    .map(({ title }) => title)

beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new CalendarClient(thunderbird)
  await client.openCalendarTab()
  await client.catchInvitations()
  calendarId = await client.createCalendar('Verknüpft')
  otherId = await client.createCalendar('Anderer')
  protectedId = await client.createCalendar('Nur lesen')
  await client.addIcs(
    calendarId,
    ics(
      event('erster', 1, 'X-LINUS-LINK:gruppe', 'STATUS:TENTATIVE'),
      event('fremde-gruppe', 2, 'X-LINUS-LINK:andere'),
      event('allein', 3, 'STATUS:CONFIRMED'),
    ),
  )
  await client.addIcs(otherId, ics(event('zweiter', 20, 'X-LINUS-LINK:gruppe')))
  await client.setCalendarReadOnly(protectedId, true)
})
afterAll(async () => {
  await thunderbird?.stop()
})
beforeEach(async () => {
  await client.sentInvitations()
})

describe('Verknüpfung und Status am Termin', () => {
  it('liefert die Kennung der Gruppe und ob der Termin provisorisch ist', async () => {
    const [read] = await call<CalendarItems[]>('getItems', utc(6, 1), utc(6, 4), [calendarId])
    const marks = Object.fromEntries(
      (read?.items ?? []).map(({ id, linkId, isProvisional }) => [id, { linkId, isProvisional }]),
    )
    expect(marks).toEqual({
      erster: { linkId: 'gruppe', isProvisional: true },
      'fremde-gruppe': { linkId: 'andere', isProvisional: false },
      allein: { linkId: null, isProvisional: false },
    })
  })

  it('findet die Gruppe über alle Kalender und Zeiten', async () => {
    expect((await linked('gruppe')).map(({ id }) => id)).toEqual(['erster', 'zweiter'])
    expect(await linked('gibt-es-nicht')).toEqual([])
  })

  it('führt die Gruppe nach, wenn sich Termine ausserhalb des Add-ins ändern', async () => {
    await linked('spaeter')
    await client.addIcs(otherId, ics(event('neu-dazu', 25, 'X-LINUS-LINK:spaeter')))
    expect((await linked('spaeter')).map(({ id }) => id)).toEqual(['neu-dazu'])

    await call('deleteItem', { calendarId: otherId, id: 'neu-dazu', recurrenceId: null }, 'all')
    expect(await linked('spaeter')).toEqual([])
  })

  it('macht einen Termin definitiv und löst seine Verknüpfung', async () => {
    const ref = { calendarId: otherId, id: 'zweiter', recurrenceId: null }
    const definite = await call<Item>('modifyItem', ref, { isProvisional: false }, 'all')
    expect(definite).toMatchObject({ isProvisional: false, linkId: 'gruppe' })
    expect(await client.storedIcs(otherId, 'zweiter')).toContain('STATUS:CONFIRMED')

    const released = await call<Item>('modifyItem', ref, { linkId: null }, 'all')
    expect(released.linkId).toBeNull()
    expect(await client.storedIcs(otherId, 'zweiter')).not.toContain('X-LINUS-LINK')
    expect((await linked('gruppe')).map(({ id }) => id)).toEqual(['erster'])
  })
})

describe('Mehrere Termine auf einmal anlegen', () => {
  it('legt alle an, provisorisch und verknüpft', async () => {
    const group = { linkId: 'gebucht', isProvisional: true }
    const added = await call<Item[]>('addItems', [draft(3, group), draft(4, group)])

    expect(added.map(({ startMs }) => startMs)).toEqual([utc(5, 3, 9), utc(5, 4, 9)])
    expect(new Set(added.map(({ id }) => id)).size).toBe(2)
    expect(await linked('gebucht')).toMatchObject([group, group])
    expect(await client.storedIcs(calendarId, added[0]?.id ?? '')).toContain('STATUS:TENTATIVE')
  })

  it('lässt keinen stehen, wenn einer scheitert, und verständigt niemanden', async () => {
    const half = { title: 'Halbe Gruppe', attendees: guests }
    const message = await failure(
      'addItems',
      [draft(10, half), draft(11, half), draft(12, { ...half, calendarId: protectedId })],
      true,
    )

    expect(message).toContain('calendar-read-only')
    expect(await titlesInMay()).not.toContain('Halbe Gruppe')
    expect(await client.sentInvitations()).toEqual([])
  })

  it('nimmt schon Gespeichertes zurück, wenn der Kalender mittendrin versagt', async () => {
    const half = { title: 'Abgebrochen', attendees: guests }
    await client.chrome(
      `const { cal } = ChromeUtils.importESModule('resource:///modules/calendar/calUtils.sys.mjs');
       const found = cal.manager.getCalendarById(arguments[0]);
       (found.wrappedJSObject ?? found).addItem = async () => { throw new Error('Platte voll'); };`,
      [otherId],
    )
    const message = await failure(
      'addItems',
      [draft(24, half), draft(25, half), draft(26, { ...half, calendarId: otherId })],
      true,
    )

    expect(message).toContain('Platte voll')
    expect(await titlesInMay()).not.toContain('Abgebrochen')
    expect(await client.sentInvitations()).toEqual([])
  })

  it('verschickt die Einladungen nur mit Ja, je Termin eine', async () => {
    await call('addItems', [draft(17, { attendees: guests })])
    expect(await client.sentInvitations()).toEqual([])

    await call(
      'addItems',
      [draft(18, { attendees: guests }), draft(19, { attendees: guests })],
      true,
    )
    expect(await client.sentInvitations()).toMatchObject([
      { method: 'REQUEST', to: ['mailto:vera@example.com'] },
      { method: 'REQUEST', to: ['mailto:vera@example.com'] },
    ])
  })

  it('teilt den Eingeladenen auf Wunsch mit, dass der Termin definitiv ist', async () => {
    const [added] = await call<Item[]>('addItems', [
      draft(28, { attendees: guests, isProvisional: true }),
    ])
    const ref = { calendarId, id: added?.id, recurrenceId: null }
    await call('modifyItem', ref, { isProvisional: false }, 'all', true)

    expect(await client.sentInvitations()).toMatchObject([
      { method: 'REQUEST', to: ['mailto:vera@example.com'], uid: added?.id },
    ])
  })
})
