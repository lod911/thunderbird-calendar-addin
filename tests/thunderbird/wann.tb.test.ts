import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { CalendarItems, Item } from '../../src/core/calendar/types'
import { atMinutes, isoDate, startOfDay } from '../../src/core/time/days'
import { addDays, startOfWeek } from '../../src/core/time/week'
import { ics, icsEvent } from '../support/ics'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let thunderbird: RunningThunderbird
let client: CalendarClient
let calendarId: string

const HOUR_PX = 44
const today = startOfDay(Date.now())
const monday = startOfWeek(today)
const pressed = '.pick .pkh .seg [aria-pressed="true"]'
const miniToday = `.mini .md[data-date="${isoDate(today)}"]`

async function stored(id: string): Promise<Item | undefined> {
  const read = await client.api<CalendarItems[]>(
    `getItems(${monday}, ${addDays(monday, 7)}, ${JSON.stringify([calendarId])})`,
  )
  return read[0]?.items.find((item) => item.id === id)
}

// Alles erfunden.
beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new CalendarClient(thunderbird)
  calendarId = await client.createCalendar('Arbeit', '#1f6feb')
  await client.addIcs(
    calendarId,
    ics(
      icsEvent({
        uid: 'sitzung',
        title: 'Sitzung',
        startMs: atMinutes(today, 7 * 60),
        endMs: atMinutes(today, 8 * 60),
      }),
      icsEvent({
        uid: 'kunde',
        title: 'Kundentermin',
        startMs: atMinutes(today, 13 * 60),
        endMs: atMinutes(today, 14 * 60),
      }),
    ),
  )
  await client.openCalendarTab()
  await client.waitForElements('.blk', 2)
})
afterAll(async () => {
  await thunderbird?.stop()
})

describe('Overlay «Wann?» im echten Thunderbird', () => {
  it('öffnet sich, wenn ein Termin auf einen Tag der Monatsleiste gezogen wird', async () => {
    await client.drag('.blk[data-item="sitzung"]', miniToday, { x: 5, y: 5 })

    await client.waitForElements('.pick .tgc')
    expect(await client.texts('.pick .pkh b')).toEqual(['Wann?'])
    expect(await client.texts('.pick .pkh .what')).toEqual(['Termin «Sitzung» · 1 h'])
    expect(await client.texts(pressed)).toEqual(['Tag'])
    expect((await stored('sitzung'))?.startMs).toBe(atMinutes(today, 7 * 60))
    await client.screenshot('wann-tag.png')
  })

  it('zeigt drei Monate und führt von dort zurück zur Uhrzeit', async () => {
    await client.click('.pick .pkh [data-view="months"]')

    await client.waitForElements('.pick .hmo', 3)
    expect(await client.texts(pressed)).toEqual(['3 Monate'])
    await client.screenshot('wann-monate.png')

    await client.click(`.pick .hc[data-date="${isoDate(today)}"]`)
    await client.waitForElements('.pick .tgc')
    expect(await client.texts(pressed)).toEqual(['Tag'])
  })

  it('setzt den Termin mit einem Klick auf die Uhrzeit und speichert ihn', async () => {
    await client.clickAt('.pick .tgc', { x: 40, y: 10 * HOUR_PX + 4 })

    await client.waitFor(
      'gespeichert',
      async () => (await stored('sitzung'))?.startMs === atMinutes(today, 10 * 60),
    )
    expect((await stored('sitzung'))?.endMs).toBe(atMinutes(today, 11 * 60))
    expect(await client.texts('.pick')).toEqual([])
    expect((await client.texts('.toast .msg'))[0]).toMatch(/^Verschoben auf .+, 10:00–11:00$/)
  })

  it('setzt mit der echten Maus einen gezogenen Zeitraum, auch über besetzte Zeit (K13.2)', async () => {
    await client.drag('.blk[data-item="sitzung"]', miniToday, { x: 5, y: 5 })
    await client.waitForElements('.pick .tgc .blk[data-item="kunde"]')

    // Der Block «Kundentermin» beginnt um 13:00; gedrückt wird knapp darunter
    await client.mouseDrag('.pick .blk[data-item="kunde"]', '.pick .tgc', {
      x: 40,
      y: 11 * HOUR_PX,
    })

    await client.waitFor(
      'gespeichert',
      async () => (await stored('sitzung'))?.startMs === atMinutes(today, 11 * 60),
    )
    expect((await stored('sitzung'))?.endMs).toBe(atMinutes(today, 13 * 60))
    // Der Klick, den der Browser nach dem Loslassen meldet, wählt nichts und öffnet nichts
    expect(await client.texts('.pick')).toEqual([])
    expect(await client.texts('.panel')).toEqual([])
  })
})
