// K3.5: Der Dialog «Einstellungen» im echten Thunderbird. Kein Link wird angeklickt: Das öffnete
// den Browser des Systems.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let thunderbird: RunningThunderbird
let client: CalendarClient

const DIALOG = '[role="dialog"].setd'
const field = (key: string) => `${DIALOG} select[data-k="${key}"]`
const chosen = async (key: string) => (await client.texts(`${field(key)} option:checked`))[0]
const openSettings = async () => {
  await client.click('.tb [data-act="settings"]')
  await client.waitForElements(DIALOG)
}
async function openTab(index: number): Promise<void> {
  await client.click(`${DIALOG} [role="tab"]:nth-child(${index})`)
}
const closed = () =>
  client.waitFor('Dialog geschlossen', async () => (await client.texts(DIALOG)).length === 0)

beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new CalendarClient(thunderbird)
  await client.createCalendar('Arbeit', '#1f6feb')
  await client.openCalendarTab()
  await client.waitForElements('.tb [data-act="settings"]')
})
afterAll(async () => {
  await thunderbird?.stop()
})

describe('Einstellungen im echten Thunderbird', () => {
  it('öffnet den Dialog mit den vier Laschen', async () => {
    await openSettings()

    expect(await client.texts(`${DIALOG} [role="tab"]`)).toEqual([
      'Allgemein',
      'Change-Log',
      '3rd-Party Libraries',
      'Über',
    ])
    expect(await chosen('newEventStart')).toBe('Ganztägig')
    expect(await chosen('newTaskStart')).toBe('08:00')
    await client.screenshot('einstellungen-allgemein.png')
  })

  it('eine Änderung gilt sofort und bleibt über das Schliessen des Tabs hinaus', async () => {
    // Die Auswahl steht an der Stelle in der Liste: «Ganztägig», 06:00, 07:00, 08:00, 09:00, 10:00
    await client.fill(field('newEventStart'), '5')
    await client.fill(field('startView'), '2')
    expect(await chosen('newEventStart')).toBe('10:00')
    await client.click(`${DIALOG} [data-act="close"]`)
    await closed()

    await client.click('.tb [data-act="new-event"]')
    await client.waitForElements('.panel')
    expect(await client.values('.panel [data-f="startTime"]')).toEqual(['10:00'])
    await client.click('.panel [data-act="close"]')

    await client.closeCalendarTab()
    await client.openCalendarTab()
    await client.waitForElements('.tb [data-act="settings"]')
    expect(await client.texts('.tb [data-view][aria-pressed="true"]')).toEqual(['Monat'])
    await openSettings()
    expect(await chosen('newEventStart')).toBe('10:00')
    expect(await chosen('startView')).toBe('Monat')
  })

  it('zeigt im Change-Log die installierte Version und ihre Neuerungen', async () => {
    const { version } = (await client.addon()) ?? { version: '' }
    await openTab(2)

    const titles = await client.waitForElements(`${DIALOG} [role="tabpanel"] > h3`)
    expect(titles).toContain(`Installiert: Version ${version}`)
    const entries = await client.texts(`${DIALOG} [role="tabpanel"] > .clog h4`)
    expect(entries[0]).toMatch(new RegExp(`^${version.replaceAll('.', '\\.')} `))
    // Ob GitHub erreichbar ist, hängt vom Rechner ab; eine der drei Auskünfte steht da
    const note = await client.waitFor('Auskunft zur neuesten Version', async () => {
      const [text] = await client.texts(`${DIALOG} [role="status"]`)
      return text && !text.startsWith('Sucht') ? text : null
    })
    expect(note).toMatch(/neueste Version|nicht feststellen|steht bereit/)
    await client.screenshot('einstellungen-changelog.png')
  })

  it('listet die verwendeten Pakete', async () => {
    await openTab(3)

    await client.waitForElements(`${DIALOG} table.libs`, 2)
    const names = await client.texts(`${DIALOG} table.libs tbody th`)
    expect(names).toContain('preact')
    expect(names).toContain('vitest')
    await client.screenshot('einstellungen-libraries.png')
  })

  it('zeigt unter «Über» Urhebervermerk und Lizenz, auch im dunklen Schema', async () => {
    await openTab(4)

    const [text] = await client.waitForElements(`${DIALOG} .copyright`)
    expect(text).toContain('Copyright (C) 2026 Li.O.')
    expect((await client.texts(`${DIALOG} details pre`))[1]).toContain('GNU GENERAL PUBLIC LICENSE')
    await client.setDark(true)
    await client.screenshot('einstellungen-ueber-dunkel.png')
    await openTab(1)
    await client.waitForElements(field('defaultReminder'))
    await client.screenshot('einstellungen-allgemein-dunkel.png')
    await client.setDark(false)
  })

  // Thunderbirds Rollbalken liegt über dem Inhalt; er deckte den rechten Rand der Felder zu
  it('lässt rechts Platz für den Rollbalken, damit er nichts zudeckt (V198)', async () => {
    const measured = await client.page<{ scrolls: boolean; covered: string[] }>(
      `const panel = content.document.querySelector('${DIALOG} .tabp');
       panel.scrollTop = panel.scrollHeight;
       const edge = panel.getBoundingClientRect().right;
       const covered = [...panel.querySelectorAll('select, .rc, .sub')]
         .filter((element) => element.getBoundingClientRect().right > edge - 14)
         .map((element) => element.dataset.k || element.className);
       return { scrolls: panel.scrollHeight > panel.clientHeight, covered };`,
    )
    await client.screenshot('einstellungen-rand.png')

    expect(measured).toEqual({ scrolls: true, covered: [] })
  })
})
