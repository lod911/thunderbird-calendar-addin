// Verknüpfte Termine auf einem CalDAV-Server (K15.5): Kennung und Status überstehen den Weg über
// den Server, und was andere Geräte dort ändern, kommt in der Gruppe an. Alles erfunden.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { CalendarItems, Item } from '../../src/core/calendar/types'
import { CaldavServer } from '../support/caldav-server'
import { ics } from '../support/ics'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

const HOUR = 3_600_000
let thunderbird: RunningThunderbird
let client: CalendarClient
let server: CaldavServer
let calendarId: string

const call = <T>(name: string, ...args: unknown[]) =>
  client.api<T>(`${name}(${args.map((arg) => JSON.stringify(arg)).join(', ')})`)
const linked = async (linkId: string) =>
  (await call<CalendarItems[]>('getLinked', linkId))
    .flatMap(({ items }) => items)
    .toSorted((a, b) => (a.startMs ?? 0) - (b.startMs ?? 0))
const draft = (day: number, linkId: string, title = 'Projektstart') => ({
  calendarId,
  type: 'event',
  title,
  startMs: Date.UTC(2027, 4, day, 9),
  endMs: Date.UTC(2027, 4, day, 9) + HOUR,
  linkId,
  isProvisional: true,
})
/** Gleicht den Kalender mit dem Server ab, wie es Thunderbird von selbst alle paar Minuten tut */
const refresh = () =>
  client.chrome(
    `const { cal } = ChromeUtils.importESModule('resource:///modules/calendar/calUtils.sys.mjs');
     cal.manager.getCalendarById(arguments[0]).refresh();`,
    [calendarId],
  )

beforeAll(async () => {
  server = await CaldavServer.start()
  server.put(
    'vom-handy',
    ics(`BEGIN:VEVENT
UID:vom-handy
SUMMARY:Vom Handy
DTSTART:20270601T080000Z
DTEND:20270601T090000Z
STATUS:TENTATIVE
X-LINUS-LINK:handy
END:VEVENT`),
  )
  thunderbird = await startThunderbird()
  client = new CalendarClient(thunderbird)
  await client.openCalendarTab()
  calendarId = await client.chrome<string>(
    `const { cal } = ChromeUtils.importESModule('resource:///modules/calendar/calUtils.sys.mjs');
     Services.io.offline = false;
     const calendar = cal.manager.createCalendar('caldav', Services.io.newURI(arguments[0]));
     calendar.name = 'Server';
     calendar.setProperty('cache.enabled', true);
     cal.manager.registerCalendar(calendar);
     return calendar.id;`,
    [server.url],
  )
  await client.waitFor(
    'Termin vom Server',
    async () => (await linked('handy')).length === 1,
    20_000,
  )
})
afterAll(async () => {
  await thunderbird?.stop()
  await server?.stop()
})

describe('Verknüpfte Termine auf einem CalDAV-Server', () => {
  it('liest Kennung und Status, die ein anderes Gerät geschrieben hat', async () => {
    expect(await linked('handy')).toMatchObject([
      { title: 'Vom Handy', linkId: 'handy', isProvisional: true },
    ])
  })

  it('legt die Gruppe auf dem Server an, provisorisch und verknüpft', async () => {
    const added = await call<Item[]>('addItems', [draft(3, 'gebucht'), draft(4, 'gebucht')])
    expect(added).toHaveLength(2)

    const texts = server.texts().filter((text) => text.includes('X-LINUS-LINK:gebucht'))
    expect(texts).toHaveLength(2)
    for (const text of texts) expect(text).toContain('STATUS:TENTATIVE')
    expect(await linked('gebucht')).toMatchObject([
      { isProvisional: true, linkId: 'gebucht' },
      { isProvisional: true, linkId: 'gebucht' },
    ])
  })

  it('bucht definitiv und löst die Verknüpfung auch auf dem Server', async () => {
    const [first] = await linked('gebucht')
    const ref = { calendarId, id: first?.id, recurrenceId: null }
    await call('modifyItem', ref, { isProvisional: false, linkId: null }, 'all')

    const text = server.texts().find((entry) => entry.includes(`UID:${first?.id}`))
    expect(text).toContain('STATUS:CONFIRMED')
    expect(text).not.toContain('X-LINUS-LINK')
    expect(await linked('gebucht')).toHaveLength(1)
  })

  it('nimmt das Gebuchte vom Server, wenn er mittendrin ablehnt', async () => {
    server.writesLeft = 1
    const message = await call('addItems', [
      draft(10, 'halb', 'Halbe Gruppe'),
      draft(11, 'halb', 'Halbe Gruppe'),
    ]).then(
      () => 'kein Fehler',
      (error: Error) => error.message,
    )
    server.writesLeft = Number.POSITIVE_INFINITY

    expect(message).not.toBe('kein Fehler')
    expect(server.texts().filter((text) => text.includes('Halbe Gruppe'))).toEqual([])
    expect(await linked('halb')).toEqual([])
  })

  it('führt die Gruppe nach, wenn ein anderes Gerät einen Termin löscht', async () => {
    for (const [path, { ics: text }] of server.items) {
      if (text.includes('X-LINUS-LINK:handy')) server.items.delete(path)
    }
    // Der Stand des Kalenders ändert sich mit jedem Schreiben; ein fremder Termin genügt
    server.put(
      'anderer',
      ics(`BEGIN:VEVENT
UID:anderer
SUMMARY:Anderer
DTSTART:20270602T080000Z
DTEND:20270602T090000Z
X-LINUS-LINK:neu
END:VEVENT`),
    )
    await refresh()

    await client.waitFor('Abgleich', async () => (await linked('neu')).length === 1, 20_000)
    expect(await linked('handy')).toEqual([])
  })
})
