// Mehrere Meldungen zugleich an Thunderbirds echtem Kalender: «Rückgängig» gibt es nur, solange es
// genau seine eigene Aktion zurücknehmen kann.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { CalendarItems, Item } from '../../src/core/calendar/types'
import { atMinutes, isoDate } from '../../src/core/time/days'
import { addDays, startOfWeek } from '../../src/core/time/week'
import { ics, icsEvent } from '../support/ics'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let thunderbird: RunningThunderbird
let client: CalendarClient
let calendarId: string

const HOUR_PX = 44
const monday = startOfWeek(Date.now())
const day = (offset: number, hour = 0) => atMinutes(addDays(monday, offset), hour * 60)
const column = (offset: number) => `.tgc[data-date="${isoDate(day(offset))}"]`
const atHour = (hour: number) => ({ x: 30, y: hour * HOUR_PX + 6 })
const block = (id: string) => `.blk[data-item="${id}"]`

async function stored(title: string): Promise<Item[]> {
  const read = await client.api<CalendarItems[]>(
    `getItems(${day(0)}, ${day(7)}, ${JSON.stringify([calendarId])})`,
  )
  return (read[0]?.items ?? []).filter((item) => item.title === title)
}
const starts = async (title: string) =>
  (await stored(title)).map(({ startMs }) => startMs).toSorted()

const messages = () => client.texts('.toast .msg')
const undoCount = async (which = '.toast') =>
  (await client.texts(`${which} [data-act="undo"]`)).length

async function drag(id: string, offset: number, hour: number): Promise<void> {
  await client.waitForElements(block(id))
  await client.drag(block(id), column(offset), atHour(hour))
}
async function remove(selector: string): Promise<void> {
  await client.waitForElements(selector)
  await client.press(selector)
  await client.waitForElements('.panel [data-act="delete"]')
  await client.click('.panel [data-act="delete"]')
}

beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new CalendarClient(thunderbird)
  calendarId = await client.createCalendar('Arbeit', '#1f6feb')
  await client.addIcs(
    calendarId,
    ics(
      icsEvent({ uid: 'sitzung', title: 'Sitzung', startMs: day(1, 9), endMs: day(1, 10) }),
      icsEvent({ uid: 'kunde', title: 'Kunde', startMs: day(1, 13), endMs: day(1, 14) }),
      icsEvent({ uid: 'besuch', title: 'Besuch', startMs: day(0, 13), endMs: day(0, 14) }),
      icsEvent({
        uid: 'serie',
        title: 'Standup',
        startMs: day(2, 9),
        endMs: day(2, 10),
        extra: ['RRULE:FREQ=DAILY;COUNT=3'],
      }),
    ),
  )
  await client.openCalendarWeek()
  await client.waitForElements('.blk', 6)
})
afterAll(async () => {
  await thunderbird?.stop()
})

describe('«Rückgängig» in mehreren Meldungen im echten Thunderbird', () => {
  it('nimmt bei verschiedenen Terminen auch die ältere Aktion für sich allein zurück', async () => {
    await drag('kunde', 1, 15)
    await client.waitFor('verschoben', async () => (await starts('Kunde'))[0] === day(1, 15))
    await drag('besuch', 0, 15)
    await client.waitFor('verschoben', async () => (await starts('Besuch'))[0] === day(0, 15))
    await client.waitFor('zwei Knöpfe', async () => (await undoCount()) === 2)

    await client.click('.toast:last-child [data-act="undo"]')

    await client.waitFor('zurück', async () => (await starts('Kunde'))[0] === day(1, 13))
    expect(await starts('Besuch')).toEqual([day(0, 15)])
  })

  it('bietet nach dem Löschen nur noch das Löschen an, nicht das Verschieben davor', async () => {
    await drag('sitzung', 1, 11)
    await client.waitFor('verschoben', async () => (await starts('Sitzung'))[0] === day(1, 11))
    await remove(block('sitzung'))
    await client.waitFor('gelöscht', async () => (await messages())[0] === 'Gelöscht: Sitzung')

    expect((await messages())[1]).toMatch(/^Verschoben auf /)
    expect(await undoCount('.toast:nth-child(2)')).toBe(0)

    await client.click('.toast:first-child [data-act="undo"]')
    await client.waitFor('zurück', async () => (await starts('Sitzung'))[0] === day(1, 11))
  })

  it('holt nach zwei gelöschten Vorkommen einer Serie genau das zweite zurück', async () => {
    for (const [offset, left] of [
      [2, 2],
      [3, 1],
    ] as const) {
      await remove(`${column(offset)} ${block('serie')}`)
      await client.waitForElements('.dlg [data-answer="this"]')
      await client.click('.dlg [data-answer="this"]')
      await client.waitFor('gelöscht', async () => (await stored('Standup')).length === left)
      await client.waitFor('gemeldet', async () => (await undoCount('.toast:first-child')) === 1)
    }
    await client.waitFor('zwei Meldungen', async () => {
      const shown = await messages()
      return shown[0] === 'Gelöscht: Standup' && shown[1] === 'Gelöscht: Standup'
    })
    expect(await undoCount('.toast:nth-child(2)')).toBe(0)

    await client.click('.toast:first-child [data-act="undo"]')

    await client.waitFor('zurück', async () => (await stored('Standup')).length === 2)
    expect(await starts('Standup')).toEqual([day(3, 9), day(4, 9)])
  })

  it('verwirft nach dem Umwandeln keine spätere Bearbeitung', async () => {
    await client.waitForElements(block('kunde'))
    await client.press(block('kunde'))
    await client.waitForElements('.panel .ph [data-type="task"]')
    await client.click('.panel .ph [data-type="task"]')
    await client.click('.panel [data-act="save"]')
    const task = await client.waitFor('umgewandelt', async () =>
      (await stored('Kunde')).find(({ type }) => type === 'task'),
    )
    await client.waitFor('gemeldet', async () => (await messages())[0]?.startsWith('In Aufgabe'))

    await drag(task.id, 1, 16)
    await client.waitFor('verschoben', async () => (await starts('Kunde'))[0] === day(1, 16))

    await client.waitFor('gemeldet', async () => (await messages())[1]?.startsWith('In Aufgabe'))
    expect(await undoCount('.toast:nth-child(2)')).toBe(0)
    expect(await undoCount('.toast:first-child')).toBe(1)
  })
})
