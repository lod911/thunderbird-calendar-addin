// V184: Der Kalender-Tab zeigt Thunderbirds Zeile mit der Adresse `moz-extension://…` nicht.
// Das trifft nur den eigenen Tab und geht von selbst zurück, sobald er eine andere Seite zeigt.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let thunderbird: RunningThunderbird
let client: CalendarClient

const hidden = async () => !(await client.isAddressBarShown())

beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new CalendarClient(thunderbird)
  await client.openCalendarTab()
})
afterAll(async () => {
  await thunderbird?.stop()
})

describe('Adresszeile im Kalender-Tab (V184)', () => {
  it('ist im Kalender-Tab ausgeblendet', async () => {
    await client.waitFor('Adresszeile weg', hidden)

    await client.screenshot('adresszeile-weg.png')
  })

  it('bleibt ausgeblendet, wenn alles Alte wieder eingeblendet ist', async () => {
    await client.setTakeover(false)

    expect(await client.isAddressBarShown()).toBe(false)

    await client.setTakeover(true)
    expect(await client.isAddressBarShown()).toBe(false)
  })

  it('bleibt in einem fremden Inhalts-Tab stehen', async () => {
    await client.showForeignPage('newTab')

    expect(await client.isAddressBarShown()).toBe(true)
  })

  it('ist nach dem Schliessen und erneuten Öffnen des Kalender-Tabs wieder ausgeblendet', async () => {
    await client.closeCalendarTab()
    await client.openCalendarTab()

    await client.waitFor('Adresszeile weg', hidden)
  })

  it('kommt von selbst zurück, sobald der Tab eine andere Seite zeigt', async () => {
    await client.showForeignPage('thisTab')

    await client.waitFor('Adresszeile da', () => client.isAddressBarShown())
  })
})
