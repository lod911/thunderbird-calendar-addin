// Die Knöpfe, die der User in Linus-Kalender und Linus-Aufgaben in Thunderbirds oberste
// Symbolleiste gesetzt hat, stehen beim ersten Öffnen der Lasche sofort da (K17.1a).
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

type Which = 'first' | 'second'

let thunderbird: RunningThunderbird
let client: CalendarClient

const CALENDAR = 'calendar-addin_lod911-spacesButton-linus_kalender'
const TASKS = 'calendar-addin_lod911-spacesButton-linus_aufgaben'
const SAVED = {
  [CALENDAR]: ['address-book', 'spacer', 'add-ons-and-themes'],
  [TASKS]: ['add-ons-and-themes', 'spacer', 'address-book'],
}
const MONITOR = 'linusKalenderToolbarMonitor'

const inWindow = (which: Which) =>
  `const win = [...Services.wm.getEnumerator('mail:3pane')][${which === 'first' ? 0 : 1}];
   const tabmail = win.document.getElementById('tabmail');
   const shown = () => [...win.document.querySelectorAll('unified-toolbar [item-id]')]
     .filter((item) => !item.hidden && win.getComputedStyle(item).display !== 'none').map((item) => item.getAttribute('item-id'));`

/** Speichert die Belegung der Leiste, wie es Thunderbirds «Symbolleiste anpassen» tut */
const saveToolbar = (state: Record<string, string[]>) =>
  client.chrome<null>(
    `Services.xulStore.setValue('chrome://messenger/content/messenger.xhtml', 'unifiedToolbar',
       'state', JSON.stringify(arguments[0]));
     Services.obs.notifyObservers(null, 'unified-toolbar-state-change');
     return null;`,
    [state],
  )

/** Klickt den Knopf der Bereichsleiste; die Antwort ist die Leiste beim nächsten Bild danach */
const toolbarAfterClick = async (button: string, which: Which = 'first') => {
  await client.waitFor('Knopf der Bereichsleiste', () =>
    client.chrome<boolean>(
      `${inWindow(which)} return Boolean(win.document.getElementById(arguments[0]));`,
      [button],
    ),
  )
  return client.chrome<string[]>(
    `${inWindow(which)}
     win.document.getElementById(arguments[0]).click();
     await new Promise((resolve) => win.setTimeout(resolve, 0));
     return shown();`,
    [button],
  )
}

const shownToolbar = () => client.chrome<string[]>(`${inWindow('first')} return shown();`)

const storedToolbar = () =>
  client.chrome<Record<string, string[]>>(
    `return JSON.parse(Services.xulStore.getValue('chrome://messenger/content/messenger.xhtml',
       'unifiedToolbar', 'state'));`,
  )

/** Schliesst alle Laschen ausser der ersten */
const closeTabs = (which: Which = 'first') =>
  client.chrome<null>(
    `${inWindow(which)}
     for (const tab of tabmail.tabInfo.slice(1)) tabmail.closeTab(tab);
     return null;`,
  )

const monitorCount = () =>
  client.chrome<number>(
    `${inWindow('first')}
     return tabmail.tabMonitors.filter((monitor) => monitor.monitorName === arguments[0]).length;`,
    [MONITOR],
  )

/** Wie viele Zuhörer der Wechsel des Bereichs hat, Thunderbirds eigene eingeschlossen */
const spaceListenerCount = () =>
  client.chrome<number>(
    `${inWindow('first')}
     return Services.els.getListenerInfoFor(win.document.getElementById('spacesToolbar'))
       .filter((listener) => listener.type === 'spacechange').length;`,
  )

const ownButtonsGone = () =>
  client.waitFor('Knöpfe entfernt', async () => {
    const { buttons } = await client.spaceOrder()
    return !buttons.some((id) => id.startsWith('linus_'))
  })

beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new CalendarClient(thunderbird)
})
afterEach(async () => {
  await closeTabs()
})
afterAll(async () => {
  await thunderbird?.stop()
})

describe('Die oberste Symbolleiste beim ersten Öffnen einer Linus-Lasche', () => {
  it('zeigt die Vorgabe, wenn der User sie nie angepasst hat', async () => {
    const calendar = await toolbarAfterClick(CALENDAR)
    const tasks = await toolbarAfterClick(TASKS)

    expect(calendar).toContain('search-bar')
    expect(tasks).toEqual(calendar)
  })

  it('zeigt sofort die gespeicherte Belegung, in beiden Laschen je die eigene', async () => {
    await saveToolbar(SAVED)

    expect(await toolbarAfterClick(CALENDAR)).toEqual(SAVED[CALENDAR])
    expect(await toolbarAfterClick(TASKS)).toEqual(SAVED[TASKS])
    // Zurück in die offene Lasche
    expect(await toolbarAfterClick(CALENDAR)).toEqual(SAVED[CALENDAR])
  })

  it('zeigt sie auch, wenn Linus-Aufgaben zuerst geöffnet wird', async () => {
    await saveToolbar(SAVED)

    expect(await toolbarAfterClick(TASKS)).toEqual(SAVED[TASKS])
  })

  it('zeigt sie auch im zweiten Hauptfenster', async () => {
    await saveToolbar(SAVED)
    await client.openSecondMainWindow()
    try {
      expect(await toolbarAfterClick(CALENDAR, 'second')).toEqual(SAVED[CALENDAR])
      expect(await toolbarAfterClick(TASKS, 'second')).toEqual(SAVED[TASKS])
    } finally {
      await client.closeSecondMainWindow()
    }
  })

  it('zeigt sie auch nach dem Aus- und Einschalten des Add-ins, und aus bleibt nichts zurück', async () => {
    await saveToolbar(SAVED)
    expect(await monitorCount()).toBe(1)
    const listeners = await spaceListenerCount()

    await client.setAddonEnabled(false)
    await ownButtonsGone()
    expect(await monitorCount()).toBe(0)
    expect(await spaceListenerCount()).toBe(listeners - 1)

    await client.setAddonEnabled(true)
    expect(await toolbarAfterClick(CALENDAR)).toEqual(SAVED[CALENDAR])
    expect(await toolbarAfterClick(TASKS)).toEqual(SAVED[TASKS])
    expect(await monitorCount()).toBe(1)
  })

  it('bleibt gleich, wenn der User alles Alte wieder einblendet und wieder ausblendet', async () => {
    // Auch Thunderbirds eigene Knöpfe für den alten Kalender, sofern der User sie gesetzt hat
    const saved = {
      mail: ['calendar', 'search-bar', 'tasks'],
      [CALENDAR]: ['calendar', 'tasks', 'address-book'],
      [TASKS]: ['address-book', 'tasks', 'calendar'],
    }
    await saveToolbar(saved)
    const inEveryTab = async () => {
      const toolbars = {
        mail: await toolbarAfterClick('mailButton'),
        [TASKS]: await toolbarAfterClick(TASKS),
        [CALENDAR]: await toolbarAfterClick(CALENDAR),
      }
      return { toolbars, stored: await storedToolbar() }
    }
    expect(await inEveryTab()).toEqual({ toolbars: saved, stored: saved })

    await client.waitFor('Seite bereit', () => client.isCalendarTabShown())
    await client.setTakeover(false)
    try {
      // Die gezeigte Lasche, ohne Wechsel, und danach jede
      expect(await shownToolbar()).toEqual(saved[CALENDAR])
      expect(await inEveryTab()).toEqual({ toolbars: saved, stored: saved })
    } finally {
      await client.setTakeover(true)
    }
    expect(await shownToolbar()).toEqual(saved[CALENDAR])
    expect(await inEveryTab()).toEqual({ toolbars: saved, stored: saved })
  })

  it('stört Linus-Kalender nicht, wenn Thunderbirds Schnittstelle fehlt, und nennt den Grund', async () => {
    await client.setAddonEnabled(false)
    await ownButtonsGone()
    await client.chrome(`${inWindow('first')} tabmail.registerTabMonitor = undefined; return null;`)
    try {
      await client.setAddonEnabled(true)
      await client.openCalendarTab()

      expect(await client.isCalendarTabShown()).toBe(true)
      expect((await client.spaceOrder()).buttons.slice(0, 3)).toEqual([
        'mailButton',
        'linus_kalender',
        'linus_aufgaben',
      ])
      const errors = await client.chrome<string[]>(
        `const storage = Cc['@mozilla.org/consoleAPI-storage;1'].getService(Ci.nsIConsoleAPIStorage);
         return storage.getEvents().filter((event) => event.level === 'error')
           .map((event) => event.arguments.map(String).join(' '))
           .filter((text) => text.includes('Symbolleiste'));`,
      )
      expect(errors).toHaveLength(1)
      expect(errors[0]).toMatch(/^\[Linus-Kalender\] .*registerTabMonitor/)
    } finally {
      await client.chrome(`${inWindow('first')} delete tabmail.registerTabMonitor; return null;`)
    }
  })
})
