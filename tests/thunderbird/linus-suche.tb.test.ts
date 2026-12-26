// Linus-Kalender zusammen mit Linus-Suche im selben Thunderbird: Einstellungs- und Befehls-Gespräch
// mit dem echten Add-in. Läuft nur, wenn LINUS_SEARCH_DIST auf einen Build von Linus-Suche zeigt
// (dessen Ordner `dist`):
//   LINUS_SEARCH_DIST=/pfad/zu/thunderbird-search-addin/dist npx vitest run --project thunderbird linus-suche
// Alles erfunden; gesendet wird nichts.
import fs from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

const SEARCH_DIST = process.env.LINUS_SEARCH_DIST ?? ''
const hasLinusSearch = SEARCH_DIST !== '' && fs.existsSync(path.join(SEARCH_DIST, 'manifest.json'))
const DIALOG = '[role="dialog"].setd'
const MAIL = {
  messageId: 'offerte-31@example.com',
  subject: 'Offerte Dach',
  from: 'Petra Keller <petra.keller@example.com>',
  date: new Date(Date.now() - 2 * 3_600_000),
  body: 'Anbei die Offerte.',
}

let thunderbird: RunningThunderbird
let client: CalendarClient

interface Line {
  label: string
  hint: string
}
const LINES = `return [...content.document.querySelectorAll('.pal [role="option"]')]
  .map((line) => ({ label: line.firstChild.textContent, hint: line.querySelector('span')?.textContent ?? '' }));`
/** Die Zeilen des Befehlsmenüs, die Linus-Suche gehören */
const searchLines = async () =>
  (await client.page<Line[]>(LINES)).filter((line) => line.hint.startsWith('Linus-Suche'))
const searchListed = () =>
  client.waitFor('Befehle von Linus-Suche', async () => (await searchLines()).length > 0)
const run = (label: string) =>
  client.page(
    `[...content.document.querySelectorAll('.pal [role="option"]')]
       .find((entry) => entry.firstChild.textContent === ${JSON.stringify(label)}).click();`,
  )

describe.skipIf(!hasLinusSearch)('Linus-Kalender neben Linus-Suche', () => {
  beforeAll(async () => {
    thunderbird = await startThunderbird({ extraAddons: [SEARCH_DIST] })
    client = new CalendarClient(thunderbird)
    await client.createCalendar('Arbeit', '#1f6feb')
    await client.addMailAccount()
    await client.addMail(MAIL)
  })
  afterAll(async () => {
    await thunderbird?.stop()
  })

  it('zeigt die Einstellungen von Linus-Suche als eigene Gruppe im Dialog', async () => {
    await client.openCalendarTab()
    await client.click('.tb [data-act="settings"]')
    await client.waitFor(
      'Gruppe von Linus-Suche',
      async () => (await client.texts(`${DIALOG} .setn .grp`)).length === 2,
    )

    expect(await client.texts(`${DIALOG} .setn .grp`)).toEqual(['Linus-Kalender', 'Linus-Suche'])
    await client.click(`${DIALOG} [data-act="close"]`)
    await client.waitFor('Dialog zu', async () => (await client.texts(DIALOG)).length === 0)
  })

  it('zeigt die vier Befehle von Linus-Suche im Befehlsmenü des Kalender-Tabs', async () => {
    await client.pressCommandsShortcut('page')
    await searchListed()

    const lines = await searchLines()
    expect(lines).toHaveLength(4)
    expect(lines.every((line) => line.label.trim() !== '')).toBe(true)
  })

  it('führt einen davon aus, ohne Fehlermeldung, und schliesst das Befehlsmenü', async () => {
    const [first] = await searchLines()
    if (!first) throw new Error('Kein Befehl von Linus-Suche')

    await run(first.label)

    await client.waitFor('Befehlsmenü zu', async () => (await client.texts('.pal')).length === 0)
    expect(await client.texts('.toast.bad .msg')).toEqual([])
  })

  it('zeigt sie auch im kleinen Fenster bei der Mail', async () => {
    await client.showMail(MAIL.subject)
    await client.pressCommandsShortcut()
    await client.waitFor('Fenster bei der Mail', () => client.isMailWindowOpen())
    await client.inMailWindow(searchListed)

    expect(await client.inMailWindow(searchLines)).toHaveLength(4)
  })
})
