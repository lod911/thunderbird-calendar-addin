import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let thunderbird: RunningThunderbird
let client: CalendarClient
let workId: string
let privateId: string

/** Thunderbirds eigener Haken in der Kalenderliste des alten Kalenders */
const OWN_CHECK = 'calendar-main-in-composite'
const row = (id: string) => `.calrow[data-calendar="${id}"] input`
const isChecked = (id: string) =>
  client.page<boolean>(
    `return content.document.querySelector(${JSON.stringify(row(id))})?.checked ?? null`,
  )

beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new CalendarClient(thunderbird)
  workId = await client.createCalendar('Arbeit', '#1f6feb')
  privateId = await client.createCalendar('Privat', '#bf3989')
  await client.setCalendarProperty(privateId, OWN_CHECK, false)
  await client.openCalendarTab()
  await client.waitForElements('.calrow', 2)
})
afterAll(async () => {
  await thunderbird?.stop()
})

describe('Haken der Kalender beim allerersten Start (V95)', () => {
  it('übernimmt einmal, was in Thunderbirds eigenem Kalender abgewählt ist', async () => {
    await client.waitFor('übernommen', async () => (await isChecked(privateId)) === false)

    expect(await isChecked(workId)).toBe(true)
  })

  it('lässt Thunderbirds eigenen Haken stehen und übernimmt kein zweites Mal', async () => {
    await client.click(row(privateId))
    await client.waitFor('eingeblendet', async () => (await isChecked(privateId)) === true)

    expect(await client.calendarProperty(privateId, OWN_CHECK)).toBe(false)

    await client.closeCalendarTab()
    await client.openCalendarTab()
    await client.waitForElements('.calrow', 2)
    // Zeit geben: Ein zweites Übernehmen käme erst nach dem Lesen der Kalender
    await client.waitForElements('.side .mini')
    await new Promise((resolve) => setTimeout(resolve, 500))

    expect(await isChecked(privateId)).toBe(true)
  })
})
