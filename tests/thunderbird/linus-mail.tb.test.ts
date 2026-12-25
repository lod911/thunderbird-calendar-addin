// Linus-Kalender zusammen mit Linus-Mail im selben Thunderbird (V145, V154).
// Läuft nur, wenn LINUS_MAIL_DIST auf einen Build von Linus-Mail zeigt (dessen Ordner `dist`):
//   LINUS_MAIL_DIST=/pfad/zu/thunderbird-mail-addin/dist npx vitest run --project thunderbird linus-mail
// Alles erfunden; gesendet wird nichts.
import fs from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { atMinutes, isoDate } from '../../src/core/time/days'
import { addDays, startOfWeek } from '../../src/core/time/week'
import { icsLocal, icsMessage } from '../support/ics'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

const MAIL_DIST = process.env.LINUS_MAIL_DIST ?? ''
const hasLinusMail = MAIL_DIST !== '' && fs.existsSync(path.join(MAIL_DIST, 'manifest.json'))

let thunderbird: RunningThunderbird
let client: CalendarClient

const EDITOR = 'editor/editor.html'
const INTRO = 'Folgende Zeiten wären bei mir möglich:'
const HOUR_PX = 44
const monday = addDays(startOfWeek(Date.now()), 7)
const thursday = addDays(monday, 3)
const column = (dayMs: number) => `.zg .fc[data-date="${isoDate(dayMs)}"]`
const at = (hour: number) => ({ x: 30, y: ((hour * 60 - 480) / 60) * HOUR_PX })

const INVITATION = `BEGIN:VEVENT
   UID:workshop
   SUMMARY:Workshop
   DTSTAMP:20270105T080000Z
   DTSTART:${icsLocal(atMinutes(thursday, 10 * 60))}
   DTEND:${icsLocal(atMinutes(thursday, 11 * 60))}
   ORGANIZER;CN=Rita Beispiel:mailto:rita@example.com
   ATTENDEE;CN=Ben Muster;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:ben.muster@example.com
   END:VEVENT`

/** Was im Editor von Linus-Mail steht, sobald er die Mail geladen hat */
const editorHtml = () =>
  client.waitFor(
    'Editor von Linus-Mail',
    () =>
      client.inPopup(EDITOR, () =>
        client.page<string | null>(
          `const area = content.document.querySelector('[contenteditable="true"]');
           const html = area ? area.innerHTML : '';
           return html.includes(${JSON.stringify(INTRO)}) ? html : null;`,
        ),
      ),
    30_000,
  )

async function closeAll() {
  // Zuerst die versteckte Mail: Schlösse der Editor zuerst, fragte Linus-Mail nach dem Entwurf
  await client.closeComposeWindows()
  await client.closePopups(EDITOR)
  const open = async () => ({
    compose: await client.composeWindows(),
    editors: (await client.popupUrls()).filter((url) => url.includes(EDITOR)),
  })
  await client
    .waitFor('Fenster zu', async () => {
      await client.closePopups(EDITOR)
      const { compose, editors } = await open()
      return compose.length === 0 && editors.length === 0
    })
    .catch(async (error: unknown) => {
      throw new Error(`${String(error)} Offen: ${JSON.stringify(await open())}`)
    })
}

describe.skipIf(!hasLinusMail)('Linus-Kalender neben Linus-Mail', () => {
  beforeAll(async () => {
    thunderbird = await startThunderbird({ extraAddons: [MAIL_DIST] })
    client = new CalendarClient(thunderbird)
    await client.createCalendar('Arbeit', '#1f6feb')
    await client.catchInvitations()
    await client.addMailAccount()
    await client.addMail({
      messageId: 'workshop@example.com',
      subject: 'Workshop',
      from: 'Rita Beispiel <rita@example.com>',
      date: new Date(Date.now() - 3_600_000),
      body: 'Hallo Ben\n\nPasst dir der Donnerstag für den Workshop?\n\nGruss, Rita',
      calendar: { method: 'REQUEST', ics: icsMessage('REQUEST', INVITATION) },
    })
    await client.openCalendarTab()
    await client.waitForElements('.tb')
  })
  afterAll(async () => {
    await thunderbird?.stop()
  })

  it('zeigt die Einladungskarte, und beide Knöpfe stehen bei der Mail (V145)', async () => {
    await client.showMail('Workshop')
    await client.waitForCard()

    expect(await client.cardTexts('h3')).toEqual(['Workshop'])
    expect(await client.cardTexts('.actions button')).toHaveLength(4)
    const buttons = await client.chrome<string[]>(
      `const about = Services.wm.getMostRecentWindow('mail:3pane').document
         .getElementById('tabmail').currentAboutMessage;
       return [...about.document.querySelectorAll('[id$="-messageDisplayAction-toolbarbutton"]')]
         .map((button) => button.id).sort();`,
    )
    expect(buttons).toEqual([
      'calendar-addin_lod911-messageDisplayAction-toolbarbutton',
      'mail-addin_lod911-messageDisplayAction-toolbarbutton',
    ])
    await client.screenshot('linus-mail-karte.png')
  })

  it('bringt die Tabelle aus «Zeit finden» in den Editor von Linus-Mail (V154)', async () => {
    await client.openCalendarTab()
    await client.click('.tb .seg [data-area="findTime"]')
    await client.waitForElements('.zg .fc', 7)
    await client.click('.tb [aria-label="Nächste Woche"]')
    await client.waitForElements(column(thursday))
    await client.pressAt(column(thursday), at(14))
    await client.waitForElements('.zs ol li')

    await client.click('.zs [data-act="insert"]')

    const html = await editorHtml()
    expect(html).toContain('<table')
    expect(html).toContain('14:00–15:00 Uhr')
    await client.screenshotPopup(EDITOR, 'linus-mail-tabelle.png')
    await closeAll()
  })

  it('bringt die Tabelle auch in die Antwort auf die Einladung, über das Zitat (V155)', async () => {
    await client.showMail('Workshop')
    await client.waitForCard()
    await client.cardPress('find-time')
    await client.waitForElements('.zs .ctx')
    expect(await client.texts('.zs [data-act="insert"]')).toEqual([
      'Als Tabelle in die Antwort einfügen',
    ])

    await client.click('.zs [data-act="insert"]')

    const html = await editorHtml()
    expect(html).toContain('<table')
    // Die versteckte Mail trägt die Tabelle über dem Zitat; Linus-Mail zeigt das Zitat darunter
    const [body = ''] = await client.composeBodies()
    expect(body.indexOf('<blockquote')).toBeGreaterThan(body.indexOf('</table>'))
    expect(await client.composeWindows()).toMatchObject([{ subject: 'Re: Workshop' }])
    await client.screenshotPopup(EDITOR, 'linus-mail-antwort.png')
    await closeAll()
  })
})
