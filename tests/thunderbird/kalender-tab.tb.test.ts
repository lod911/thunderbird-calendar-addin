import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startOfWeek } from '../../src/core/time/week'
import { ics } from '../support/ics'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let thunderbird: RunningThunderbird
let client: CalendarClient

const pad = (value: number) => String(value).padStart(2, '0')

beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new CalendarClient(thunderbird)
})
afterAll(async () => {
  await thunderbird?.stop()
})

describe('Kalender-Tab', () => {
  it('öffnet sich über den Knopf «Linus-Kalender» in der Bereichsleiste', async () => {
    expect(await client.spaceButtonTitle()).toBe('Linus-Kalender')

    await client.openCalendarTab()

    expect(await client.page('return content.document.title')).toBe('Linus-Kalender')
    expect(
      await client.page(
        'return [...content.document.querySelectorAll("[role=group] button")].map((b) => b.textContent)',
      ),
    ).toEqual(['Planen', 'Zeit finden', 'Heute'])
    expect(
      await client.page('return content.document.querySelector("[aria-pressed=true]").textContent'),
    ).toBe('Planen')
    await client.screenshot('kalender-tab.png')
  })

  it('misst die Lesezeit der laufenden Woche je Kalender', async () => {
    const calendarId = await client.createCalendar('Messung')
    const monday = new Date(startOfWeek(Date.now()))
    const day = `${monday.getFullYear()}${pad(monday.getMonth() + 1)}${pad(monday.getDate())}`
    await client.addIcs(
      calendarId,
      ics(
        [
          'BEGIN:VEVENT',
          'UID:messung-serie',
          'SUMMARY:Jeden Tag',
          `DTSTART:${day}T100000`,
          `DTEND:${day}T110000`,
          'RRULE:FREQ=DAILY;COUNT=3',
          'END:VEVENT',
        ].join('\n'),
        ['BEGIN:VTODO', 'UID:messung-aufgabe', 'SUMMARY:Offen', 'END:VTODO'].join('\n'),
      ),
    )

    await client.page('content.document.querySelector(".measurement button").click()')
    const rows = await client.waitFor('Tabelle der Messung', () =>
      client.page<string[][] | null>(`
        const rows = [...content.document.querySelectorAll('.measurement tbody tr')];
        return rows.length ? rows.map((row) => [...row.children].map((c) => c.textContent)) : null;
      `),
    )

    const row = rows.find(([name]) => name === 'Messung')
    expect(row?.slice(0, 5)).toEqual(['Messung', 'storage', '3', '3', '1'])
    expect(row?.[5]).toMatch(/^\d+ ms$/)
    await client.screenshot('kalender-tab-messung.png')
  })

  it('holt den offenen Tab nach vorn, statt einen zweiten zu öffnen', async () => {
    await client.openCalendarTab()
    await client.chrome(`
      const tabmail = Services.wm.getMostRecentWindow('mail:3pane').document.getElementById('tabmail');
      tabmail.switchToTab(tabmail.tabInfo[0]);
    `)
    expect(await client.isCalendarTabShown()).toBe(false)

    await client.openCalendarTab()

    expect(await client.calendarTabCount()).toBe(1)
    expect(await client.isCalendarTabShown()).toBe(true)
  })
})
