// Linus-Kalender zusammen mit Linus-Mail im selben Thunderbird (V145, V154).
// Läuft nur, wenn LINUS_MAIL_DIST auf einen Build von Linus-Mail zeigt (dessen Ordner `dist`):
//   LINUS_MAIL_DIST=/pfad/zu/thunderbird-mail-addin/dist npx vitest run --project thunderbird linus-mail
// Alles erfunden; gesendet wird nichts.
import fs from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { atMinutes, isoDate, startOfDay } from '../../src/core/time/days'
import { addDays, startOfWeek } from '../../src/core/time/week'
import { ics, icsLocal, icsMessage } from '../support/ics'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

const MAIL_DIST = process.env.LINUS_MAIL_DIST ?? ''
const hasLinusMail = MAIL_DIST !== '' && fs.existsSync(path.join(MAIL_DIST, 'manifest.json'))

let thunderbird: RunningThunderbird
let client: CalendarClient
let calendarId: string

const TODAY_8 = atMinutes(startOfDay(Date.now()), 8 * 60)
const TASK = `BEGIN:VTODO
   UID:belege
   DTSTAMP:20270101T080000Z
   SUMMARY:Belege prüfen
   DTSTART:${icsLocal(TODAY_8)}
   DUE:${icsLocal(TODAY_8 + 30 * 60_000)}
   END:VTODO`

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
    calendarId = await client.createCalendar('Arbeit', '#1f6feb')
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
    await client.waitForElements('.zs .bez')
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

  // Reinen Text lässt Linus-Mail in Thunderbirds Fenster: Dort steht die Mail samt Datei bereit
  it('öffnet die Mail zum Zuweisen in Thunderbirds Fenster zum Verfassen, mit der Datei (V170)', async () => {
    const erika = 'Erika Muster <erika@example.org>'
    await client.addIcs(calendarId, ics(TASK))
    await client.openCalendarTab()
    await client.click('.tb .seg [data-area="plan"]')
    await client.click('.tb .nav-today')
    await client.waitForElements('[data-item="belege"]')
    await client.press('[data-item="belege"]')
    await client.waitForElements('.panel [data-act="assign"]')
    await client.click('.panel [data-act="assign"]')
    await client.waitForElements('.dlg #assign-to')
    await client.fill('.dlg #assign-to', erika)

    await client.click('.dlg [data-answer="open"]')

    await client.waitFor('Mail offen', async () => (await client.composeWindows()).length > 0)
    // Linus-Mail hat Zeit, die Mail zu übernehmen; bei reinem Text tut es das nicht
    await new Promise((resolve) => setTimeout(resolve, 6000))
    expect((await client.popupUrls()).filter((url) => url.includes(EDITOR))).toEqual([])
    expect(
      await client.chrome<boolean>(
        `const win = Services.wm.getMostRecentWindow('msgcompose');
         return win.windowState !== win.STATE_MINIMIZED && !win.document.hidden;`,
      ),
    ).toBe(true)
    expect(await client.composeWindows()).toEqual([
      { subject: 'Aufgabe: Belege prüfen', to: erika },
    ])
    expect((await client.composeBodies())[0]).toContain('Titel: Belege prüfen')
    expect((await client.composeAttachments()).map(({ name }) => name)).toEqual(['Aufgabe.ics'])

    await client.simulateSent()

    await client.waitFor('wartet auf', async () =>
      ((await client.storedIcs(calendarId, 'belege')) ?? '').includes('X-LINUS-WAITING'),
    )
    await closeAll()
  })

  it('öffnet «Antworten» aus dem Befehlsmenü im Editor von Linus-Mail (K8.6)', async () => {
    await client.showMail('Workshop')
    await client.pressCommandsShortcut()
    await client.waitFor('Fenster bei der Mail', () => client.isMailWindowOpen())
    await client.inMailWindow(() => client.waitForElements('.pal [role="option"]'))

    await client.inMailWindow(() =>
      client.page(
        `[...content.document.querySelectorAll('.pal [role="option"]')]
          .find((entry) => entry.firstChild.textContent === 'Antworten').click();`,
      ),
    )

    await client.waitFor(
      'Editor von Linus-Mail',
      async () => (await client.popupUrls()).some((url) => url.includes(EDITOR)),
      30_000,
    )
    await client.waitFor(
      'Fenster bei der Mail geschlossen',
      async () => !(await client.isMailWindowOpen()),
    )
    // Genau eine Antwort: Linus-Mail hat übernommen, der Kalender hat nicht selbst noch eine geöffnet
    expect(await client.composeWindows()).toMatchObject([{ subject: 'Re: Workshop' }])
    await closeAll()
  })

  it('öffnet «Zeit finden» aus der Mail im Editor und fügt die Tabelle dort ein (K8.9)', async () => {
    await client.showMail('Workshop')
    await client.pressCommandsShortcut()
    await client.waitFor('Fenster bei der Mail', () => client.isMailWindowOpen())
    await client.inMailWindow(() => client.waitForElements('.pal [role="option"]'))
    await client.inMailWindow(() =>
      client.page(
        `[...content.document.querySelectorAll('.pal [role="option"]')]
          .find((entry) => entry.firstChild.textContent === 'Antworten').click();`,
      ),
    )
    await client.waitFor(
      'Editor von Linus-Mail',
      () =>
        client
          .inPopup(EDITOR, () =>
            client.page<boolean>(
              `return content.document.querySelector('[contenteditable="true"]') !== null &&
                 content.document.querySelector('[data-command="view.palette"]') !== null;`,
            ),
          )
          .catch(() => false),
      30_000,
    )

    // Im Editor: der Befehl aus der Palette
    await client.inPopup(EDITOR, () =>
      client.page(
        `content.document.querySelector('[data-command="view.palette"]').click();
         await new Promise((r) => setTimeout(r, 300));
         const input = content.document.querySelector('.palette input');
         input.value = 'Zeit finden';
         input.dispatchEvent(new content.Event('input', { bubbles: true }));
         await new Promise((r) => setTimeout(r, 300));
         content.document.querySelector('.palette [data-command="insert.findTime"]').click();`,
      ),
    )

    // Der Kalender-Tab zeigt «Zeit finden» mit dem Bezug zur offenen Mail
    await client.waitForElements('.zs .bez')
    expect((await client.texts('.zs .bez')).join(' ')).toContain('Re: Workshop')
    expect(await client.texts('.zs [data-act="insert"]')).toEqual([
      'Als Tabelle in die offene Mail einfügen',
    ])
    await client.click('.tb [aria-label="Nächste Woche"]')
    await client.waitForElements(column(thursday))
    await client.pressAt(column(thursday), at(16))
    await client.waitFor('Vorschlag um 16 Uhr', async () =>
      (await client.texts('.zs ol li')).some((text) => text.includes('16:00')),
    )
    await client.screenshot('linus-mail-zeit-finden-offene-mail.png')

    await client.click('.zs [data-act="insert"]')

    const html = await editorHtml()
    expect(html).toContain('<table')
    expect(html).toContain('16:00–17:00 Uhr')
    // Dieselbe Mail: Es ist keine zweite aufgegangen
    expect(await client.composeWindows()).toMatchObject([{ subject: 'Re: Workshop' }])
    expect((await client.popupUrls()).filter((url) => url.includes(EDITOR))).toHaveLength(1)
    await client.screenshotPopup(EDITOR, 'linus-mail-tabelle-offene-mail.png')
    await closeAll()
  })

  it('stellt «Linus-Editor» und «Linus-Kalender» zuoberst ins Rechtsklick-Menü der Mail (K8.7)', async () => {
    await client.showMail('Workshop')
    const title = 'Schnellaktionen für «Workshop»'

    const list = await client.quickMenu('list', { title })
    // Linus-Mail bietet sein Menü nur in der Nachrichtenliste an
    const page = await client.quickMenu('page', { title })

    expect(list?.top).toEqual(['Linus-Editor', 'Linus-Kalender'])
    expect(page?.top).toEqual(['Linus-Kalender'])
  })

  it('zeigt die Einstellungen von Linus-Mail im selben Dialog und ändert sie dort (K8.8)', async () => {
    const DIALOG = '[role="dialog"].setd'
    const field = `${DIALOG} [data-mk="sendCheck"]`
    const openSection = (label: string) =>
      client.page(
        `[...content.document.querySelectorAll('${DIALOG} [role="tab"]')]
          .find((tab) => tab.textContent === ${JSON.stringify(label)}).click();`,
      )
    await client.openCalendarTab()
    await client.click('.tb [data-act="settings"]')
    await client.waitFor(
      'Gruppe von Linus-Mail',
      async () => (await client.texts(`${DIALOG} .setn .grp`)).length === 2,
    )

    expect(await client.texts(`${DIALOG} .setn .grp`)).toEqual(['Linus-Kalender', 'Linus-Mail'])
    expect((await client.texts(`${DIALOG} .setn [role="tab"]`)).slice(6)).toEqual([
      'Arbeitsweise',
      'Text',
      'Antworten und Senden',
      'Bilder und Sicherung',
      'Quick Actions',
      'Über',
    ])
    await openSection('Antworten und Senden')
    expect(await client.values(field)).toEqual(['errors'])
    await client.screenshot('einstellungen-linus-mail.png')

    await client.fill(field, 'off')
    await client.click(`${DIALOG} [data-act="close"]`)
    // Gespeichert hat Linus-Mail: Beim nächsten Öffnen nennt es den neuen Wert
    await client.click('.tb [data-act="settings"]')
    await client.waitFor(
      'Gruppe von Linus-Mail',
      async () => (await client.texts(`${DIALOG} .setn .grp`)).length === 2,
    )
    await openSection('Antworten und Senden')

    expect(await client.values(field)).toEqual(['off'])
    await client.fill(field, 'errors')
    await client.fill(`${DIALOG} input[type="search"]`, 'schriftart')
    expect(await client.texts(`${DIALOG} [role="tabpanel"] h3`)).toEqual(['Linus-Mail · Text'])
    await client.setDark(true)
    await client.screenshot('einstellungen-linus-mail-suche-dunkel.png')
    await client.setDark(false)
    await client.click(`${DIALOG} [data-act="close"]`)
  })
})
