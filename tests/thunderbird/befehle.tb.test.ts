// K6.2: Befehlsmenü im echten Thunderbird: im Mail-Tab im kleinen Fenster, im Kalender-Tab als
// Overlay. Alles erfunden; es wird nichts gesendet und nichts empfangen.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { CalendarItems, Item } from '../../src/core/calendar/types'
import { startOfDay } from '../../src/core/time/days'
import { alphabetical } from '../support/order'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let thunderbird: RunningThunderbird
let client: CalendarClient

const today = startOfDay(Date.now())
const MAIL = {
  messageId: 'offerte-21@example.com',
  subject: 'Offerte Dach',
  from: 'Petra Keller <petra.keller@example.com>',
  date: new Date(today - 2 * 3_600_000),
  body: ['Guten Tag Herr Muster', '', 'Anbei die Offerte.', '', 'Petra Keller'].join('\r\n'),
}
const SECOND = {
  messageId: 'rechnung-22@example.com',
  subject: 'Rechnung Gerüst',
  from: 'Rita Beispiel <rita@example.com>',
  date: new Date(today - 3 * 3_600_000),
  body: 'Die Rechnung folgt.',
}
// Das Befehlsmenü zeigt seine Zeilen nach dem Alphabet, auch die zum gewählten Eintrag
const GENERAL = alphabetical([
  'Neuer Termin …',
  'Neue Aufgabe …',
  'Gehe zu: Planen',
  'Gehe zu: Zeit finden',
  'Gehe zu: Heute',
  'Linus-Aufgaben öffnen',
  'Mit Server synchronisieren',
  'Einstellungen …',
])
const FOR_MAIL = alphabetical([
  'Aufgabe: nächster Tag, 08:00',
  'Aufgabe: Freitag, 08:00',
  'Aufgabe: nächste Woche, 08:00',
  'Aufgabe aus dieser Mail …',
  'Termin aus dieser Mail …',
  'Antworten',
  'Allen antworten',
  'Weiterleiten',
  'Spam',
  'Löschen',
  ...GENERAL,
])
const LABELS = `return [...content.document.querySelectorAll('.pal [role="option"]')]
  .map((line) => line.firstChild.textContent);`

const tasks = async (): Promise<Item[]> =>
  (await client.api<CalendarItems[]>('getTasks("all")')).flatMap((result) => result.items)
/** Das kleine Fenster ist offen und zeigt das Befehlsmenü */
async function menuOpen(): Promise<void> {
  await client.waitFor('Fenster bei der Mail', () => client.isMailWindowOpen())
  await client.inMailWindow(() => client.waitForElements('.pal [role="option"]'))
}
const windowClosed = () =>
  client.waitFor('Fenster bei der Mail geschlossen', async () => !(await client.isMailWindowOpen()))
const target = () => client.inMailWindow(async () => (await client.texts('.pal .cx'))[0])
const labels = () => client.inMailWindow(() => client.page<string[]>(LABELS))
/** Wählt im Befehlsmenü die Zeile mit dieser Beschriftung */
const run = (label: string) =>
  client.page(
    `const line = [...content.document.querySelectorAll('.pal [role="option"]')]
      .find((entry) => entry.firstChild.textContent === ${JSON.stringify(label)});
    if (!line) throw new Error('Kein Befehl: ' + ${JSON.stringify(label)});
    line.click();`,
  )
const pressEscape = () =>
  client.page(
    `content.document.querySelector('.pal input.q').dispatchEvent(
      new content.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));`,
  )

beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new CalendarClient(thunderbird)
  await client.createCalendar('Arbeit', '#1f6feb')
  await client.addMailAccount()
  await client.addMail(MAIL)
  await client.addMail(SECOND)
  await client.showMail(MAIL.subject)
})
afterAll(async () => {
  await thunderbird?.stop()
})

describe('Befehlsmenü im Mail-Tab (V166, V167)', () => {
  it('öffnet mit Ctrl+Shift+P das kleine Fenster zur gezeigten Mail', async () => {
    await client.pressCommandsShortcut()

    await menuOpen()
    expect(await target()).toBe('Mail: Offerte Dach')
    expect(alphabetical(await labels())).toEqual(FOR_MAIL)
    expect(
      await client.inMailWindow(() =>
        client.page<string>('return content.document.activeElement?.className ?? ""'),
      ),
    ).toBe('q')
    // Der Kalender-Tab kommt dafür nicht nach vorn
    expect(await client.isCalendarTabShown()).toBe(false)
    await client.screenshotMailWindow('befehle-mail.png')
  })

  it('sieht im dunklen Farbschema gleich aus', async () => {
    await client.setDark(true)
    await client.screenshotMailWindow('befehle-mail-dunkel.png')
    await client.setDark(false)
  })

  it('schliesst mit Escape', async () => {
    await client.inMailWindow(pressEscape)

    await windowClosed()
  })

  it('zeigt im Menü des Knopfs «Termin / Aufgabe» die Zeile «Befehle …»', async () => {
    expect((await client.mailAction()).items).toEqual(['Termin', 'Aufgabe', 'Befehle …'])

    await client.chooseMailAction('Befehle …')

    await menuOpen()
    expect(await target()).toBe('Mail: Offerte Dach')
    expect(alphabetical(await labels())).toEqual(FOR_MAIL)
  })
})

describe('Befehle aus dem kleinen Fenster (V168)', () => {
  it('legt mit einer Schnellaktion sofort an und zeigt die Meldung im niedrigen Fenster', async () => {
    await client.inMailWindow(() => run('Aufgabe: nächste Woche, 08:00'))

    const toast = await client.inMailWindow(
      async () => (await client.waitForElements('.toast .msg'))[0],
    )
    expect(toast).toMatch(/^Aufgabe erstellt: .+, 08:00$/)
    expect(await client.inMailWindow(() => client.texts('.pal'))).toEqual([])
    await client.waitFor('Fenster niedrig', async () => (await client.mailWindowHeight()) < 260)
    expect((await client.inMailWindow(tasks)).map((task) => task.title)).toEqual(['Offerte Dach'])
    await client.closePopups('?mail=')
    await windowClosed()
  })

  it('zeigt für «Termin aus dieser Mail …» das Feld im hohen Fenster', async () => {
    await client.pressCommandsShortcut()
    await menuOpen()

    await client.inMailWindow(() => run('Termin aus dieser Mail …'))

    await client.inMailWindow(() => client.waitForElements('.panel [data-f="title"]'))
    expect(await client.inMailWindow(() => client.values('.panel [data-f="title"]'))).toEqual([
      'Offerte Dach',
    ])
    expect(
      await client.inMailWindow(() => client.texts('.panel .ph .seg [aria-pressed="true"]')),
    ).toEqual(['Termin'])
    await client.waitFor('Fenster hoch', async () => (await client.mailWindowHeight()) > 600)
    await client.inMailWindow(() => client.click('.panel [data-act="cancel"]'))
    await windowClosed()
  })

  it('holt für «Gehe zu: Heute» den Kalender-Tab nach vorn, im Bereich Heute', async () => {
    await client.pressCommandsShortcut()
    await menuOpen()

    await client.inMailWindow(() => run('Gehe zu: Heute'))

    await windowClosed()
    await client.waitFor('Kalender-Tab vorn', () => client.isCalendarTabShown())
    await client.waitForElements('main[data-area="today"]')
  })

  it('öffnet für «Neue Aufgabe …» im Kalender-Tab das Feld', async () => {
    await client.showMail(MAIL.subject)
    await client.pressCommandsShortcut()
    await menuOpen()

    await client.inMailWindow(() => run('Neue Aufgabe …'))

    await windowClosed()
    await client.waitFor('Kalender-Tab vorn', () => client.isCalendarTabShown())
    await client.waitForElements('.panel [data-f="title"]')
    expect(await client.texts('.panel .ph .seg [aria-pressed="true"]')).toEqual(['Aufgabe'])
    await client.click('.panel [data-act="cancel"]')
  })

  it('sagt bei mehreren gewählten Mails «Nichts gewählt» und bietet nur Allgemeines', async () => {
    await client.showMail(MAIL.subject)
    await client.selectMails([MAIL.subject, SECOND.subject])

    await client.pressCommandsShortcut()

    await menuOpen()
    expect(await target()).toBe('Nichts gewählt')
    expect(alphabetical(await labels())).toEqual(GENERAL)
    await client.inMailWindow(pressEscape)
    await windowClosed()
  })
})

describe('Befehlsmenü im Kalender-Tab (V166, V167)', () => {
  it('öffnet mit Ctrl+Shift+P das Overlay, wenn der Fokus in der Seite liegt', async () => {
    await client.openCalendarWeek()
    await client.click('.tb .seg [data-area="plan"]')

    await client.pressCommandsShortcut('page')

    await client.waitForElements('.pal [role="option"]')
    expect(await client.texts('.pal')).toHaveLength(1)
    expect(await client.texts('.pal .cx')).toEqual(['Nichts gewählt'])
    expect(alphabetical(await client.page<string[]>(LABELS))).toEqual(GENERAL)
    expect(await client.isMailWindowOpen()).toBe(false)
    await pressEscape()
    expect(await client.texts('.pal')).toEqual([])
  })

  it('öffnet es auch, wenn der Fokus in Thunderbirds Oberfläche liegt', async () => {
    await client.pressCommandsShortcut('window')

    await client.waitForElements('.pal [role="option"]')
    expect(await client.texts('.pal')).toHaveLength(1)
    expect(await client.isMailWindowOpen()).toBe(false)
    await pressEscape()
  })

  it('wirkt auf den gewählten Eintrag und führt den Befehl an ihm aus', async () => {
    // Die Aufgabe aus der Schnellaktion liegt am Montag der nächsten Woche
    await client.click('.tb .nav-today + .ib + .ib')
    await client.waitForElements('[data-item]')
    await client.press('[data-item]')
    await client.waitForElements('.panel [data-f="title"]')
    await client.click('.panel [data-act="cancel"]')

    await client.pressCommandsShortcut('page')

    await client.waitForElements('.pal [role="option"]')
    expect(await client.texts('.pal .cx')).toEqual(['Aufgabe: Offerte Dach'])
    const shown = await client.page<string[]>(LABELS)
    // Ohne Suchwort in Gruppen: erst die Befehle zur gewählten Aufgabe, dann Linus-Kalender
    const groups = (await client.texts('.pal .list .grp')).filter(
      (title) => title !== 'Zuletzt verwendet',
    )
    expect(groups).toEqual(['Zur Aufgabe', 'Linus-Kalender'])
    expect(shown).toEqual(
      expect.arrayContaining([
        'Erledigt',
        'Verschieben: nächster Tag, 08:00',
        'Verschieben: in 3 Tagen, 08:00',
        'Verschieben: nächste Woche, 08:00',
        'Bearbeiten …',
        ...GENERAL,
      ]),
    )
    await client.screenshot('befehle-kalender.png')
    await client.setDark(true)
    await client.screenshot('befehle-kalender-dunkel.png')
    await client.setDark(false)

    await run('Erledigt')

    expect(await client.texts('.pal')).toEqual([])
    await client.waitFor('abgehakt', async () => (await tasks())[0]?.isCompleted === true)
    expect((await client.waitForElements('.toast .msg'))[0]).toContain('Offerte Dach')
  })

  it('merkt sich den ausgeführten Befehl: Beim nächsten Öffnen steht er unter «Zuletzt verwendet»', async () => {
    await client.pressCommandsShortcut('page')
    await client.waitForElements('.pal [role="option"]')
    await run('Gehe zu: Heute')
    await client.waitFor('Menü zu', async () => (await client.texts('.pal')).length === 0)

    await client.pressCommandsShortcut('page')
    await client.waitFor(
      'zuletzt verwendet',
      async () => (await client.texts('.pal .list .grp'))[0] === 'Zuletzt verwendet',
    )

    expect((await client.page<string[]>(LABELS))[0]).toBe('Gehe zu: Heute')
    await client.screenshot('befehle-zuletzt.png')
    await pressEscape()
  })
})

describe('Fenster zum Verfassen (V166)', () => {
  it('lässt Ctrl+Shift+P bei Thunderbirds Rechtschreibprüfung', async () => {
    expect(await client.pressShortcutInCompose()).toBe(1)

    expect(await client.isMailWindowOpen()).toBe(false)
    expect(await client.texts('.pal')).toEqual([])
  })
})
