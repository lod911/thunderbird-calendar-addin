// K12: Der Tab «Linus-Aufgaben» im echten Thunderbird mit dem, was Welle 12 bringt: das «x» im
// Suchfeld einer Spalte, die Breite des seitlichen Felds, «Im Kalender zeigen» im Menü der Zeile,
// das Befehlsmenü, der Weg zwischen den zwei Tabs und die Wahl, wohin Thunderbirds alter
// Aufgaben-Tab führt.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startOfDay } from '../../src/core/time/days'
import { addDays } from '../../src/core/time/week'
import { ics, icsTask } from '../support/ics'
import { alphabetical } from '../support/order'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let thunderbird: RunningThunderbird
let client: CalendarClient

const today = startOfDay(Date.now())
const allDay = (offset: number) => {
  const day = addDays(today, offset)
  return { startMs: day, endMs: day, isAllDay: true }
}
// Das Befehlsmenü zeigt seine Zeilen nach dem Alphabet
const TABLE = alphabetical([
  'Neue Aufgabe …',
  'Linus-Kalender öffnen',
  'Spalten Anzeige anpassen …',
  'Ansicht zurücksetzen',
  'Nur Filter zurücksetzen',
  'Nur Gruppierung und Sortierung zurücksetzen',
  'Aktualisieren',
  'Einstellungen …',
])
const TITLE_FILTER = '.tfl input[data-filter="title"]'
const GRIP = '.panel .prz'

const titles = () => client.texts('.ttable tr.trow td[data-col="title"]')
const tasksShown = () => client.waitFor('Tab der Aufgaben vorn', () => client.isTasksTabShown())
const calendarShown = () => client.waitFor('Kalender-Tab vorn', () => client.isCalendarTabShown())
const options = () =>
  client.page<string[]>(
    `return [...content.document.querySelectorAll('.pal [role="option"]')]
       .map((line) => line.firstChild.textContent);`,
  )
/** Wählt den Befehl mit dieser Beschriftung im offenen Befehlsmenü */
const run = (label: string) =>
  client.page(
    `const label = ${JSON.stringify(label)};
     const line = [...content.document.querySelectorAll('.pal [role="option"]')]
       .find((candidate) => candidate.firstChild.textContent === label);
     if (!line) throw new Error('Kein Befehl: ' + label);
     line.click();`,
  )
const menuClosed = () =>
  client.waitFor('Befehlsmenü zu', async () => (await client.texts('.pal')).length === 0)
async function closeMenu(): Promise<void> {
  await client.page(
    `content.document.querySelector('.pal input')?.dispatchEvent(
       new content.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));`,
  )
  await menuClosed()
}
const panelWidth = () =>
  client.page<number>(
    `return Math.round(content.document.querySelector('.panel').getBoundingClientRect().width);`,
  )
const storedSetting = (key: string) =>
  client.page<unknown>(
    `const stored = await content.wrappedJSObject.messenger.storage.local.get('settings');
     return stored.settings ? stored.settings[${JSON.stringify(key)}] ?? null : null;`,
  )
const focusedFilter = () =>
  client.page<string | null>(
    `return content.document.activeElement?.getAttribute('data-filter') ?? null;`,
  )
async function closePanel(): Promise<void> {
  if ((await client.texts('.panel')).length > 0) await client.click('.panel [data-act="cancel"]')
  await client.waitFor('Feld zu', async () => (await client.texts('.panel')).length === 0)
}

beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new CalendarClient(thunderbird)
  const workId = await client.createCalendar('Arbeit', '#1f6feb')
  await client.addIcs(
    workId,
    ics(
      icsTask({ uid: 'belege', title: 'Belege sortieren', ...allDay(-1) }),
      icsTask({ uid: 'offerte', title: 'Offerte Beispiel AG senden', ...allDay(1) }),
      icsTask({ uid: 'bericht', title: 'Bericht lesen' }),
    ),
  )
  await client.openTasksTab()
  await client.waitForElements('.ttable tr.trow', 3)
})
afterAll(async () => {
  await thunderbird?.stop()
})

describe('«x» im Suchfeld einer Spalte (K12.6)', () => {
  it('löscht den Inhalt mit einem Klick; der Fokus bleibt im Feld', async () => {
    expect(await client.texts('.tfl [data-clear]')).toEqual([])
    await client.fill(TITLE_FILTER, 'beleg')
    await client.waitFor('gefiltert', async () => (await titles()).length === 1)
    await client.waitForElements('.tfl [data-clear="title"]')
    await client.screenshot('aufgaben-filter-x.png')

    await client.click('.tfl [data-clear="title"]')

    await client.waitFor('wieder alle', async () => (await titles()).length === 3)
    expect(await client.values(TITLE_FILTER)).toEqual([''])
    expect(await client.texts('.tfl [data-clear]')).toEqual([])
    expect(await focusedFilter()).toBe('title')
  })
})

describe('Spalten am Spaltenkopf ziehen (K12.12)', () => {
  const heads = () =>
    client.page<string[]>(
      `return [...content.document.querySelectorAll('.ttable thead tr:first-child th[data-col]')]
         .map((head) => head.dataset.col);`,
    )
  const sorted = () =>
    client.page<string[]>(
      `return [...content.document.querySelectorAll('.ttable thead th[aria-sort]')]
         .map((head) => head.dataset.col + ' ' + head.getAttribute('aria-sort'));`,
    )

  it('zeigt beim Ziehen mit der Maus die Kante, an die die Spalte fällt, stellt sie um und sortiert dabei nicht', async () => {
    expect((await heads()).slice(0, 4)).toEqual(['title', 'due', 'calendar', 'status'])
    const before = await sorted()

    await client.mouseDrag(
      'th[data-col="status"] .st',
      'th[data-col="title"]',
      { x: 20, y: 10 },
      false,
    )

    await client.waitForElements('.ttable th.drag[data-col="status"]')
    await client.waitForElements('.ttable th.dropb[data-col="title"]')
    await client.screenshot('aufgaben-spalte-ziehen.png')

    await client.releaseMouse()

    await client.waitFor('umgestellt', async () => (await heads())[0] === 'status')
    expect((await heads()).slice(0, 4)).toEqual(['status', 'title', 'due', 'calendar'])
    expect(await sorted()).toEqual(before)
    expect(await client.texts('.ttable th.drag, .ttable th.dropb, .ttable th.dropa')).toEqual([])
  })

  it('merkt die Reihenfolge über das Schliessen des Tabs hinaus', async () => {
    await client.closeTasksTab()
    await client.openTasksTab()
    await client.waitForElements('.ttable tr.trow', 3)

    expect((await heads()).slice(0, 4)).toEqual(['status', 'title', 'due', 'calendar'])
  })

  it('sortiert mit einem Klick ohne Ziehen weiter', async () => {
    await client.mouseDrag('th[data-col="status"] .st', 'th[data-col="status"] .st', {
      x: 10,
      y: 6,
    })

    await client.waitFor('sortiert', async () => (await sorted()).join() === 'status ascending')
    expect((await heads())[0]).toBe('status')
  })

  it('schiebt die Spalte mit Alt und Pfeiltaste zurück; der Fokus bleibt auf ihrem Kopf', async () => {
    const WEBDRIVER = { alt: '\uE00A', right: '\uE014' }
    for (const _ of [1, 2, 3]) {
      await client.type('th[data-col="status"] .st', [WEBDRIVER.right], WEBDRIVER.alt)
    }

    await client.waitFor('zurück', async () => (await heads())[3] === 'status')
    expect((await heads()).slice(0, 4)).toEqual(['title', 'due', 'calendar', 'status'])
    expect(
      await client.page<string | null>(
        `return content.document.activeElement?.closest('th')?.dataset.col ?? null;`,
      ),
    ).toBe('status')
    await client.click('.tb [data-act="table-menu"]')
    await client.click('.tmenu [data-cmd="reset-view"]')
    await client.waitFor('Start', async () => (await sorted()).join() === 'due ascending')
  })
})

describe('Breite des seitlichen Felds (K12.5)', () => {
  it('lässt sich am Griff ziehen und wird gemerkt', async () => {
    await client.click('.ttable tr.trow[data-id="belege"] td[data-col="title"]')
    await client.waitForElements(GRIP)
    expect(await panelWidth()).toBe(372)

    // 80 Pixel nach links: Das Feld liegt rechts und wird breiter
    await client.drag(GRIP, GRIP, { x: 8 - 80, y: 6 })

    await client.waitFor('breiter', async () => (await panelWidth()) === 452)
    await client.waitFor('gemerkt', async () => (await storedSetting('panelWidth')) === 452)
    await client.screenshot('aufgaben-feld-breit.png')
  })

  it('gilt danach auch im Kalender-Tab', async () => {
    await closePanel()
    await client.openCalendarTab()
    await client.click('.tb [data-act="new-task"]')
    await client.waitForElements(GRIP)

    expect(await panelWidth()).toBe(452)
  })

  it('geht mit den Pfeiltasten auf dem Griff und stellt mit Doppelklick die Vorgabe her; der Tab der Aufgaben zieht nach', async () => {
    await client.page(
      `const grip = content.document.querySelector(${JSON.stringify(GRIP)});
       grip.focus();
       grip.dispatchEvent(new content.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));`,
    )
    await client.waitFor('schmaler', async () => (await panelWidth()) === 436)

    await client.page(
      `content.document.querySelector(${JSON.stringify(GRIP)})
         .dispatchEvent(new content.MouseEvent('dblclick', { bubbles: true }));`,
    )
    await client.waitFor('Vorgabe', async () => (await panelWidth()) === 372)
    await closePanel()

    await client.openTasksTab()
    await client.click('.ttable tr.trow[data-id="belege"] td[data-col="title"]')
    await client.waitForElements(GRIP)
    expect(await panelWidth()).toBe(372)
    await closePanel()
  })
})

describe('«Im Kalender zeigen» (K12.8)', () => {
  it('steht nicht mehr in der Fusszeile, sondern im Menü der Zeile, und führt in den Kalender-Tab', async () => {
    await client.openTasksTab()
    expect(await client.texts('.tfoot button')).toEqual([])

    await client.rightClick('.ttable tr.trow[data-id="offerte"] td[data-col="title"]')
    await client.waitForElements('.ctx[role="menu"] [data-cmd="showInCalendar"]')
    expect(await client.openNativeMenus()).toEqual([])
    await client.screenshot('aufgaben-zeilenmenue.png')
    await client.click('.ctx[role="menu"] [data-cmd="showInCalendar"]')

    await calendarShown()
    await client.waitForElements('[data-item="offerte"].sel')
  })

  it('fehlt im Menü einer Aufgabe ohne Termin', async () => {
    await client.openTasksTab()

    await client.rightClick('.ttable tr.trow[data-id="bericht"] td[data-col="title"]')
    await client.waitForElements('.ctx[role="menu"] [data-cmd="edit"]')

    expect(await client.texts('.ctx[role="menu"] [data-cmd="showInCalendar"]')).toEqual([])
    await client.page(
      `content.document.querySelector('.ctx[role="menu"]')?.dispatchEvent(
         new content.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));`,
    )
    await client.waitFor('Menü zu', async () => (await client.texts('.ctx')).length === 0)
  })
})

describe('Befehlsmenü im Tab «Linus-Aufgaben» (K12.9)', () => {
  it('öffnet sich mit Ctrl+Shift+P, in der Seite gedrückt', async () => {
    await client.openTasksTab()

    await client.pressCommandsShortcut('page')

    await client.waitForElements('.pal [role="option"]')
    expect(alphabetical(await options())).toEqual(TABLE)
    expect(await client.texts('.pal .cx')).toEqual(['Nichts gewählt'])
    expect(await client.isMailWindowOpen()).toBe(false)
    await client.screenshot('aufgaben-befehle.png')
    await closeMenu()
  })

  it('öffnet sich auch, wenn das Kürzel Thunderbirds eigene Oberfläche trifft', async () => {
    await client.pressCommandsShortcut('window')

    await client.waitForElements('.pal [role="option"]')
    expect(alphabetical(await options())).toEqual(TABLE)
    expect(await client.isMailWindowOpen()).toBe(false)
    await closeMenu()
  })

  it('wirkt auf die Aufgabe im seitlichen Feld: «Im Kalender zeigen»', async () => {
    await client.click('.ttable tr.trow[data-id="offerte"] td[data-col="title"]')
    await client.waitForElements('.panel input.ttl')
    await client.click('.tb [data-act="commands"]')
    await client.waitForElements('.pal [role="option"]')
    expect(await client.texts('.pal .cx')).toEqual(['Aufgabe: Offerte Beispiel AG senden'])

    await run('Im Kalender zeigen')

    await calendarShown()
    await client.waitForElements('[data-item="offerte"].sel')
  })

  it('«Linus-Kalender öffnen» holt den Kalender-Tab nach vorn', async () => {
    await client.openTasksTab()
    await closePanel()
    await client.click('.tb [data-act="commands"]')
    await client.waitForElements('.pal [role="option"]')

    await run('Linus-Kalender öffnen')

    await calendarShown()
  })
})

describe('«Linus-Aufgaben öffnen» im Befehlsmenü des Kalender-Tabs (K12.10)', () => {
  it('holt den Tab «Linus-Aufgaben» nach vorn', async () => {
    await client.openCalendarTab()
    await client.click('.tb [data-act="commands"]')
    await client.waitForElements('.pal [role="option"]')

    await run('Linus-Aufgaben öffnen')

    await tasksShown()
    expect(await client.texts('.tb .ttl')).toEqual(['Linus-Aufgaben'])
  })
})

describe('Wohin Thunderbirds alter Aufgaben-Tab führt (K12.7)', () => {
  const DIALOG = '[role="dialog"].setd'
  const SELECT = `${DIALOG} select[data-k="oldTasksTab"]`
  const chosen = () =>
    client.page<string>(
      `return content.document.querySelector(${JSON.stringify(SELECT)}).selectedOptions[0].textContent;`,
    )
  /** Wählt in der Auswahl die Möglichkeit mit dieser Beschriftung, wie es der User täte */
  const choose = (label: string) =>
    client.page(
      `const select = content.document.querySelector(${JSON.stringify(SELECT)});
       const option = [...select.options].find((candidate) => candidate.textContent === ${JSON.stringify(label)});
       if (!option) throw new Error('Nicht zur Wahl: ' + ${JSON.stringify(label)});
       select.value = option.value;
       select.dispatchEvent(new content.Event('change', { bubbles: true }));`,
    )

  it('führt nach der Wahl in den Einstellungen zu «Linus-Aufgaben», auch wenn der Tab zu war', async () => {
    await client.openCalendarTab()
    await client.setTakeover(true)
    await client.click('.tb [data-act="settings"]')
    await client.waitForElements(SELECT)
    expect(await chosen()).toBe('Linus-Kalender (Planen)')
    await choose('Linus-Aufgaben')
    await client.waitFor(
      'gespeichert',
      async () => (await storedSetting('oldTasksTab')) === 'tasks',
    )
    await client.screenshot('einstellung-alter-aufgaben-tab.png')
    await client.click(`${DIALOG} [data-act="close"]`)
    await client.closeTasksTab()

    await client.openOldTab('tasks')

    await tasksShown()
    expect(await client.oldTabs()).toEqual([])
    expect(await client.texts('.tb .ttl')).toEqual(['Linus-Aufgaben'])
  })

  it('führt mit der Vorgabe wieder in den Kalender-Tab, Bereich Planen', async () => {
    await client.openCalendarTab()
    await client.click('.tb [data-act="settings"]')
    await client.waitForElements(SELECT)
    await choose('Linus-Kalender (Planen)')
    await client.waitFor('gespeichert', async () => (await storedSetting('oldTasksTab')) === 'plan')
    await client.click(`${DIALOG} [data-act="close"]`)
    await client.openTasksTab()

    await client.openOldTab('tasks')

    await calendarShown()
    expect(await client.oldTabs()).toEqual([])
    expect(
      await client.page<string | null>(
        `return content.document.querySelector('main.area')?.getAttribute('data-area') ?? null;`,
      ),
    ).toBe('plan')
  })
})
