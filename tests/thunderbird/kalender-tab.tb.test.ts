import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let thunderbird: RunningThunderbird
let client: CalendarClient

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
    expect(await client.texts('[role=group][aria-label="Bereich"] button')).toEqual([
      'Planen',
      'Zeit finden',
      'Heute',
    ])
    expect(await client.texts('[role=group][aria-label="Bereich"] [aria-pressed=true]')).toEqual([
      'Planen',
    ])
    await client.screenshot('kalender-tab.png')
  })

  it('zeigt in der Lasche das farbige Symbol des Add-ins', async () => {
    await client.openCalendarTab()

    const icon = await client.calendarTabIcon()

    expect(icon).toContain('<title>Linus-Kalender</title>')
    expect(icon).toContain('stroke="#1f6feb"')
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
