// K12.14: Das Befehls-Gespräch im echten Thunderbird. Neben Linus-Kalender laufen die zwei
// Test-Add-ins aus `addins/`: «geschwister» trägt die Kennung eines anderen Linus-Add-ins, «fremd»
// eine unbekannte. Von ihren Seiten aus fragt die Prüfung Linus-Kalender, wie es das Add-in selbst
// täte. Alles erfunden; es wird nichts gesendet und nichts empfangen.
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startOfDay } from '../../src/core/time/days'
import { alphabetical } from '../support/order'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

const ADDINS = path.join(import.meta.dirname, 'addins')
const SIBLING_PAGE = 'geschwister.html'
const FOREIGN_PAGE = 'fremd.html'
const LINUS_CALENDAR_ID = 'calendar-addin@lod911'
const DIALOG = '[role="dialog"].setd'
const MAIL = {
  messageId: 'offerte-31@example.com',
  subject: 'Offerte Dach',
  from: 'Petra Keller <petra.keller@example.com>',
  date: new Date(startOfDay(Date.now()) - 2 * 3_600_000),
  body: 'Anbei die Offerte.',
}

let thunderbird: RunningThunderbird
let client: CalendarClient

interface Offered {
  name: string
  commands: { id: string; title: string; keywords?: string[] }[]
}

/** Schickt die Frage aus der Seite des Test-Add-ins an Linus-Kalender. `null`: keine Antwort */
async function ask<T>(pagePart: string, message: object): Promise<T | null> {
  const json = await client.inPopup(pagePart, () =>
    client.page<string>(
      `const page = content.wrappedJSObject;
       try {
         const answer = await page.browser.runtime.sendMessage(
           ${JSON.stringify(LINUS_CALENDAR_ID)}, page.JSON.parse(${JSON.stringify(JSON.stringify(message))}));
         return page.JSON.stringify(answer ?? null);
       } catch (error) {
         return page.JSON.stringify(null);
       }`,
    ),
  )
  return JSON.parse(json) as T | null
}
const runFromOutside = (id: unknown, pagePart = SIBLING_PAGE) =>
  ask<{ ok: boolean }>(pagePart, { type: 'runCommand', id })
/** Was das Test-Add-in ausführen sollte, der Reihe nach; die Liste ist danach leer */
async function siblingRuns(): Promise<string[]> {
  const json = await client.inPopup(SIBLING_PAGE, () =>
    client.page<string>(
      `const page = content.wrappedJSObject;
       const background = await page.browser.runtime.getBackgroundPage();
       return page.JSON.stringify((background.wrappedJSObject ?? background).runs.splice(0));`,
    ),
  )
  return JSON.parse(json) as string[]
}

const tasksShown = () => client.waitFor('Tab der Aufgaben vorn', () => client.isTasksTabShown())
const calendarShown = () => client.waitFor('Kalender-Tab vorn', () => client.isCalendarTabShown())
const OPTIONS = `return [...content.document.querySelectorAll('.pal [role="option"]')]
  .map((line) => line.firstChild.textContent);`
const options = () => client.page<string[]>(OPTIONS)
/** Der Zusatz rechts in der Zeile mit dieser Beschriftung, und ihr Tooltip */
const lineOf = (label: string) =>
  client.page<{ hint: string; title: string } | null>(
    `const line = [...content.document.querySelectorAll('.pal [role="option"]')]
       .find((entry) => entry.firstChild.textContent === ${JSON.stringify(label)});
     return line ? { hint: line.querySelector('span').textContent, title: line.title } : null;`,
  )
const run = (label: string) =>
  client.page(
    `const line = [...content.document.querySelectorAll('.pal [role="option"]')]
       .find((entry) => entry.firstChild.textContent === ${JSON.stringify(label)});
     if (!line) throw new Error('Kein Befehl: ' + ${JSON.stringify(label)});
     line.click();`,
  )
const menuClosed = () =>
  client.waitFor('Befehlsmenü zu', async () => (await client.texts('.pal')).length === 0)
/** Das Befehlsmenü ist offen, und das Test-Add-in hat seine Befehle genannt */
const siblingListed = () =>
  client.waitFor('Befehle des Test-Add-ins', async () =>
    (await options()).includes('Anhang grösser zeigen'),
  )

beforeAll(async () => {
  thunderbird = await startThunderbird({
    extraAddons: [path.join(ADDINS, 'geschwister'), path.join(ADDINS, 'fremd')],
  })
  client = new CalendarClient(thunderbird)
  await client.createCalendar('Arbeit', '#1f6feb')
  await client.addMailAccount()
  await client.addMail(MAIL)
  await client.waitFor('Seiten der Test-Add-ins', async () => {
    const urls = await client.popupUrls()
    return [SIBLING_PAGE, FOREIGN_PAGE].every((page) => urls.some((url) => url.endsWith(page)))
  })
})
afterAll(async () => {
  await thunderbird?.stop()
})

describe('Befehls-Gespräch: ein anderes Linus-Add-in fragt Linus-Kalender', () => {
  it('bekommt die Befehle, die ohne sein Fenster gehen', async () => {
    const answer = await ask<Offered>(SIBLING_PAGE, { type: 'commands' })

    expect(answer?.name).toBe('Linus-Kalender')
    expect(answer?.commands.map(({ id, title }) => [id, title])).toEqual([
      ['open-calendar', 'Linus-Kalender öffnen'],
      ['open-tasks', 'Linus-Aufgaben öffnen'],
      ['new-event', 'Neuer Termin …'],
      ['new-task', 'Neue Aufgabe …'],
      ['goto-plan', 'Gehe zu: Planen'],
      ['goto-find', 'Gehe zu: Zeit finden'],
      ['goto-today', 'Gehe zu: Heute'],
      ['sync', 'Mit Server synchronisieren'],
      ['settings', 'Einstellungen von Linus-Kalender …'],
    ])
    expect(answer?.commands.every((command) => (command.keywords ?? []).length > 0)).toBe(true)
  })

  it('ein Add-in mit fremder Kennung bekommt keine Antwort und öffnet nichts', async () => {
    expect(await ask(FOREIGN_PAGE, { type: 'commands' })).toBeNull()
    expect(await runFromOutside('open-tasks', FOREIGN_PAGE)).toBeNull()

    expect(await client.isTasksTabShown()).toBe(false)
    expect(await client.isCalendarTabShown()).toBe(false)
  })

  it('«Linus-Aufgaben öffnen» holt den Tab der Aufgaben nach vorn, «Linus-Kalender öffnen» den Kalender-Tab', async () => {
    expect(await runFromOutside('open-tasks')).toEqual({ ok: true })
    await tasksShown()

    expect(await runFromOutside('open-calendar')).toEqual({ ok: true })
    await calendarShown()
  })

  it('«Neue Aufgabe …» öffnet das Feld im Kalender-Tab, auch wenn ein anderer Tab vorn ist', async () => {
    await client.showMail(MAIL.subject)
    expect(await client.isCalendarTabShown()).toBe(false)

    expect(await runFromOutside('new-task')).toEqual({ ok: true })

    await calendarShown()
    await client.waitForElements('.panel [data-f="title"]')
    expect(await client.texts('.panel .ph .seg [aria-pressed="true"]')).toEqual(['Aufgabe'])
    await client.click('.panel [data-act="cancel"]')
  })

  it('«Gehe zu: Heute» und die Einstellungen kommen im Kalender-Tab an', async () => {
    expect(await runFromOutside('goto-today')).toEqual({ ok: true })
    await client.waitForElements('main[data-area="today"]')

    expect(await runFromOutside('settings')).toEqual({ ok: true })
    await client.waitForElements(`${DIALOG} select[data-k="toastSeconds"]`)
    await client.click(`${DIALOG} [data-act="close"]`)
    await client.waitFor('Dialog zu', async () => (await client.texts(DIALOG)).length === 0)
    expect(await runFromOutside('goto-plan')).toEqual({ ok: true })
    await client.waitForElements('main[data-area="plan"]')
  })

  it('lehnt einen Befehl ab, den es nicht anbietet', async () => {
    await client.showMail(MAIL.subject)

    expect(await runFromOutside('delete-everything')).toEqual({ ok: false })
    expect(await runFromOutside(7)).toEqual({ ok: false })

    expect(await client.isCalendarTabShown()).toBe(false)
  })

  it('weckt den schlafenden Hintergrund und öffnet den geschlossenen Kalender-Tab samt Feld', async () => {
    await client.closeCalendarTab()
    await client.terminateBackground()
    expect(await client.isBackgroundRunning()).toBe(false)

    expect(await runFromOutside('new-event')).toEqual({ ok: true })

    await calendarShown()
    await client.waitForElements('.panel [data-f="title"]')
    expect(await client.texts('.panel .ph .seg [aria-pressed="true"]')).toEqual(['Termin'])
    await client.click('.panel [data-act="cancel"]')
  })
})

describe('Befehls-Gespräch: Linus-Kalender zeigt die Befehle eines anderen Linus-Add-ins', () => {
  it('im Befehlsmenü des Kalender-Tabs, als eigene Gruppe nach den eigenen, mit Namen und Tasten des Add-ins', async () => {
    await client.openCalendarTab()
    await client.pressCommandsShortcut('page')
    await siblingListed()

    const shown = await options()
    expect(await client.texts('.pal .list .grp')).toEqual(['Linus-Kalender', 'Test-Viewer'])
    expect(shown.slice(-2)).toEqual(['Anhang drucken', 'Anhang grösser zeigen'])
    expect(shown.slice(0, -2)).toEqual(alphabetical(shown.slice(0, -2)))
    expect(shown.length).toBeGreaterThan(2)
    expect(await lineOf('Anhang grösser zeigen')).toEqual({
      hint: 'Test-Viewer · Ctrl++',
      title: 'Vergrössert den offenen Anhang',
    })
    expect(await lineOf('Anhang drucken')).toEqual({ hint: 'Test-Viewer', title: '' })
    await client.screenshot('befehle-geschwister.png')
  })

  it('findet sie über ein Suchwort des Add-ins und über dessen Namen', async () => {
    await client.fill('.pal input.q', 'lupe')
    await client.waitFor('ein Treffer', async () => (await options()).length === 1)
    expect(await options()).toEqual(['Anhang grösser zeigen'])

    await client.fill('.pal input.q', 'test-viewer')
    await client.waitFor('zwei Treffer', async () => (await options()).length === 2)
    expect(await options()).toEqual(['Anhang drucken', 'Anhang grösser zeigen'])
  })

  it('führt nach dem Tippen mit Enter die oberste Zeile aus', async () => {
    await siblingRuns()
    const enter = () =>
      client.page(
        `content.document.querySelector('.pal input.q').dispatchEvent(
           new content.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));`,
      )
    const chosen = () => client.texts('.pal [aria-selected="true"]')

    // Ein leeres Suchfeld hat keine Vorauswahl
    await client.fill('.pal input.q', '')
    await client.waitForElements('.pal .list .grp')
    expect(await chosen()).toEqual([])
    await enter()
    expect(await client.texts('.pal')).toHaveLength(1)

    await client.fill('.pal input.q', 'lupe')
    await client.waitFor('gewählt', async () => (await chosen()).length === 1)
    await enter()

    await menuClosed()
    await client.waitFor(
      'Befehl beim Test-Add-in',
      async () => (await siblingRuns()).join() === 'zoom-in',
    )

    await client.pressCommandsShortcut('page')
    await siblingListed()
  })

  it('schickt die Wahl an das Add-in und schliesst das Befehlsmenü', async () => {
    await siblingRuns()

    await run('Anhang grösser zeigen')

    await menuClosed()
    await client.waitFor('Befehl beim Test-Add-in', async () => {
      const runs = await siblingRuns()
      if (runs.length === 0) return false
      expect(runs).toEqual(['zoom-in'])
      return true
    })
    expect(await client.texts('.toast')).toEqual([])
  })

  it('meldet, wenn das Add-in den Befehl nicht ausführt', async () => {
    await client.pressCommandsShortcut('page')
    await siblingListed()

    await run('Anhang drucken')

    await client.waitForElements('.toast.bad .msg')
    expect(await client.texts('.toast.bad .msg')).toEqual([
      'Der Befehl liess sich nicht ausführen.',
    ])
    expect(await siblingRuns()).toEqual(['refuse'])
  })

  it('im Befehlsmenü des Tabs «Linus-Aufgaben»', async () => {
    await client.openTasksTab()
    await client.pressCommandsShortcut('page')
    await siblingListed()

    await run('Anhang grösser zeigen')

    await menuClosed()
    await client.waitFor(
      'Befehl beim Test-Add-in',
      async () => (await siblingRuns()).join() === 'zoom-in',
    )
    await client.closeTasksTab()
  })

  it('im kleinen Fenster bei der Mail; es schliesst, sobald das Add-in ausgeführt hat', async () => {
    await client.showMail(MAIL.subject)
    await client.pressCommandsShortcut()
    await client.waitFor('Fenster bei der Mail', () => client.isMailWindowOpen())
    await client.inMailWindow(siblingListed)
    const shown = await client.inMailWindow(options)
    expect(shown).toEqual(expect.arrayContaining(['Anhang drucken', 'Anhang grösser zeigen']))

    await client.inMailWindow(() => run('Anhang grösser zeigen'))

    await client.waitFor('Fenster zu', async () => !(await client.isMailWindowOpen()))
    expect(await siblingRuns()).toEqual(['zoom-in'])
    // Der Kalender-Tab kommt dafür nicht nach vorn
    expect(await client.isCalendarTabShown()).toBe(false)
  })
})
