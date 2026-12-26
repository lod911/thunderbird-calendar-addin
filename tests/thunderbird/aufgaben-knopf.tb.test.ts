// Die Knöpfe «Linus-Kalender» und «Linus-Aufgaben» stehen in Thunderbirds Bereichsleiste direkt
// unter «Mail», in dieser Reihenfolge; ebenso im Aufklappmenü der Bereichsleiste. Beim Abschalten
// des Add-ins bleibt nichts zurück.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let thunderbird: RunningThunderbird
let client: CalendarClient

const BUILT_IN = ['addressBookButton', 'calendarButton', 'tasksButton', 'chatButton']
const BUILT_IN_MENU = [
  'spacesPopupButtonAddressBook',
  'spacesPopupButtonCalendar',
  'spacesPopupButtonTasks',
  'spacesPopupButtonChat',
]
const OWN = ['linus_kalender', 'linus_aufgaben']

const placed = (which: 'first' | 'second' = 'first') =>
  client.waitFor('Knöpfe unter «Mail»', async () => {
    const order = await client.spaceOrder(which)
    return order.buttons[1] === OWN[0] && order.buttons[2] === OWN[1] ? order : null
  })

beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new CalendarClient(thunderbird)
})
afterAll(async () => {
  await thunderbird?.stop()
})

describe('Knöpfe in der Bereichsleiste', () => {
  it('stehen direkt unter «Mail»: erst Linus-Kalender, dann Linus-Aufgaben', async () => {
    const { buttons } = await placed()

    expect(buttons.slice(0, 3)).toEqual(['mailButton', ...OWN])
    // Thunderbirds eigene Knöpfe folgen in ihrer Reihenfolge; nichts steht doppelt
    expect(buttons.filter((id) => BUILT_IN.includes(id))).toEqual(BUILT_IN)
    expect(buttons.filter((id) => OWN.includes(id))).toEqual(OWN)
    await client.screenshot('aufgaben-knopf.png')
  })

  it('stehen im Aufklappmenü der Bereichsleiste an derselben Stelle', async () => {
    const { menu } = await placed()

    expect(menu.slice(0, 3)).toEqual(['spacesPopupButtonMail', ...OWN])
    expect(menu.filter((id) => BUILT_IN_MENU.includes(id))).toEqual(BUILT_IN_MENU)
  })

  it('sind mit einem Trennstrich von Thunderbirds eigenen Knöpfen abgesetzt (K12.11)', async () => {
    await placed()

    const lines = await client.waitFor('Trennstrich', async () => {
      const found = await client.spaceSeparators()
      return found.length > 0 ? found : null
    })

    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatchObject({
      after: 'linus_aufgaben',
      before: 'addressBookButton',
      role: 'separator',
    })
    // Ein feiner, sichtbarer Strich quer über die Leiste
    expect(lines[0]?.height).toBeGreaterThanOrEqual(1)
    expect(lines[0]?.height).toBeLessThanOrEqual(2)
    expect(lines[0]?.width).toBeGreaterThan(12)
    // Er zählt nicht als Knopf: Die Reihenfolge der Knöpfe bleibt
    expect((await client.spaceOrder()).buttons.slice(0, 4)).toEqual([
      'mailButton',
      ...OWN,
      'addressBookButton',
    ])
    await client.screenshot('aufgaben-knopf-trennstrich.png')
  })

  it('heissen «Linus-Kalender» und «Linus-Aufgaben»', async () => {
    const titles = await client.chrome<string[]>(
      `const doc = Services.wm.getMostRecentWindow('mail:3pane').document;
       return arguments[0].map((name) => {
         const button = doc.getElementById('calendar-addin_lod911-spacesButton-' + name);
         return button.title || button.getAttribute('aria-label');
       });`,
      [OWN],
    )

    expect(titles).toEqual(['Linus-Kalender', 'Linus-Aufgaben'])
  })

  it('stehen auch in einem zweiten Hauptfenster unter «Mail»', async () => {
    await client.openSecondMainWindow()

    const { buttons, menu } = await placed('second')

    expect(buttons.slice(0, 3)).toEqual(['mailButton', ...OWN])
    expect(menu.slice(0, 3)).toEqual(['spacesPopupButtonMail', ...OWN])
    expect(await client.spaceSeparators('second')).toMatchObject([
      { after: 'linus_aufgaben', before: 'addressBookButton' },
    ])
    await client.closeSecondMainWindow()
  })

  it('verschwinden beim Abschalten des Add-ins spurlos und kommen beim Einschalten wieder', async () => {
    await client.setAddonEnabled(false)
    const off = await client.waitFor('Knöpfe entfernt', async () => {
      const order = await client.spaceOrder()
      return order.buttons.some((id) => OWN.includes(id)) ? null : order
    })

    expect(off.buttons.slice(0, 5)).toEqual(['mailButton', ...BUILT_IN])
    expect(off.menu.filter((id) => OWN.includes(id))).toEqual([])
    expect(off.menu.slice(0, 5)).toEqual(['spacesPopupButtonMail', ...BUILT_IN_MENU])
    expect(await client.spaceSeparators()).toEqual([])

    await client.setAddonEnabled(true)
    const on = await placed()

    expect(on.buttons.slice(0, 3)).toEqual(['mailButton', ...OWN])
    expect(on.menu.slice(0, 3)).toEqual(['spacesPopupButtonMail', ...OWN])
    // Wieder genau einer, nicht zwei
    expect(await client.spaceSeparators()).toMatchObject([{ after: 'linus_aufgaben' }])
  })
})
