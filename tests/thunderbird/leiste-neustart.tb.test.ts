// Startet Thunderbird mit einer Linus-Lasche vorn, steht in der obersten Symbolleiste die
// Belegung, die der User für sie gespeichert hat, ohne dass er die Lasche wechselt (K17.1b).
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { packXpi } from '../../scripts/pack-xpi'
import { CalendarClient } from './calendar-client'
import { ADDON_DIR, ARTIFACTS_DIR, type RunningThunderbird, startThunderbird } from './thunderbird'

let thunderbird: RunningThunderbird
let client: CalendarClient

const CALENDAR = 'calendar-addin_lod911-spacesButton-linus_kalender'
const TASKS = 'calendar-addin_lod911-spacesButton-linus_aufgaben'
const SAVED = {
  [CALENDAR]: ['address-book', 'spacer', 'add-ons-and-themes'],
  [TASKS]: ['add-ons-and-themes', 'spacer', 'address-book'],
}

/** Die Seite in der gezeigten Lasche und die Knöpfe in der obersten Symbolleiste */
const front = () =>
  client.chrome<{ page: string | null; buttons: string[] }>(
    `const { document } = Services.wm.getMostRecentWindow('mail:3pane');
     const tab = document.getElementById('tabmail')?.currentTabInfo;
     return {
       page: tab?.browser?.currentURI?.spec.split('/').pop() ?? null,
       buttons: [...document.querySelectorAll('unified-toolbar [item-id]')]
         .filter((item) => !item.hidden).map((item) => item.getAttribute('item-id')),
     };`,
  )

beforeAll(async () => {
  const xpi = path.join(ARTIFACTS_DIR, `leiste-neustart-${process.pid}.xpi`)
  await packXpi(ADDON_DIR, xpi)
  thunderbird = await startThunderbird({ loadDevBuild: false })
  client = new CalendarClient(thunderbird)
  await thunderbird.marionette.send('Addon:Install', { path: xpi, temporary: false })
  await client.chrome(
    `Services.xulStore.setValue('chrome://messenger/content/messenger.xhtml', 'unifiedToolbar',
       'state', JSON.stringify(arguments[0]));
     Services.obs.notifyObservers(null, 'unified-toolbar-state-change');
     return null;`,
    [SAVED],
  )
})
afterAll(async () => {
  await thunderbird?.stop()
})

describe('Die oberste Symbolleiste nach einem Neustart mit einer Linus-Lasche vorn', () => {
  it.each([
    ['Linus-Kalender', 'calendar.html', SAVED[CALENDAR], () => client.openCalendarTab()],
    ['Linus-Aufgaben', 'tasks.html', SAVED[TASKS], () => client.openTasksTab()],
  ])('zeigt für %s die gespeicherte Belegung', async (_name, page, buttons, open) => {
    await open()
    expect(await client.saveSession()).toContain(page)

    await thunderbird.stop()
    thunderbird = await startThunderbird({
      loadDevBuild: false,
      profileDir: thunderbird.profileDir,
    })
    client = new CalendarClient(thunderbird)

    await client.waitFor('Lasche vorn', async () => (await front()).page === page)
    await client.waitFor(
      'gespeicherte Belegung',
      async () => JSON.stringify((await front()).buttons) === JSON.stringify(buttons),
    )
    expect(await front()).toEqual({ page, buttons })
  })
})
