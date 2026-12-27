// Der Schraubenschlüssel in Thunderbirds Add-on-Verwaltung öffnet einen eigenen Tab, der nur den
// Dialog «Einstellungen» zeigt (`options_ui`). Der Test nimmt denselben Weg wie Thunderbird:
// `runtime.openOptionsPage()`.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let thunderbird: RunningThunderbird
let client: CalendarClient

const DIALOG = '[role="dialog"].setd'
const currentPage = () =>
  client.chrome<string>(
    `const tabmail = Services.wm.getMostRecentWindow('mail:3pane').document.getElementById('tabmail');
     return tabmail.currentTabInfo.browser?.currentURI?.spec ?? '';`,
  )
const isSettingsTab = async () => (await currentPage()).endsWith('/calendar/settings.html')

describe('Tab «Einstellungen» über den Schraubenschlüssel', () => {
  beforeAll(async () => {
    thunderbird = await startThunderbird()
    client = new CalendarClient(thunderbird)
    await client.createCalendar('Arbeit', '#1f6feb')
    await client.openCalendarTab()
  })
  afterAll(async () => {
    await thunderbird?.stop()
  })

  it('öffnet einen eigenen Tab, der nur den Dialog zeigt, mit Linus-Kalender zuoberst', async () => {
    await client.page(
      'await content.wrappedJSObject.messenger.runtime.openOptionsPage(); return true',
    )
    await client.waitFor('Tab «Einstellungen»', isSettingsTab)
    await client.waitForElements(`.lsd.page ${DIALOG}`)

    expect((await client.texts(`${DIALOG} .setn .grp`))[0]).toBe('Linus-Kalender')
    expect(await client.texts(`${DIALOG} .setn [role="tab"][aria-selected="true"]`)).toEqual([
      'Allgemein',
    ])
    // Kein Kalender dahinter
    expect(await client.texts('.tb')).toEqual([])
    await client.screenshot('einstellungs-tab.png')
  })

  it('ändert eine Einstellung; der Kalender-Tab bekommt sie mit', async () => {
    await client.page(
      `const select = content.document.querySelector('${DIALOG} select[data-k="toastSeconds"]');
       select.value = '10';
       select.dispatchEvent(new content.Event('change', { bubbles: true }));`,
    )
    const stored = await client.waitFor('gespeicherte Anzeigedauer', () =>
      client.page<number | null>(
        `const { settings } = await content.wrappedJSObject.messenger.storage.local.get('settings');
         return settings?.toastSeconds === 10 ? 10 : null;`,
      ),
    )
    expect(stored).toBe(10)
  })

  it('schliesst den Tab mit «Schliessen»', async () => {
    await client.click(`${DIALOG} .shead .ib`)
    await client.waitFor('Tab geschlossen', async () => !(await isSettingsTab()))
  })
})
