// K8.6: Thunderbirds eigene Befehle an der Mail aus dem Befehlsmenü, im echten Thunderbird und
// ohne Linus-Mail. Alles erfunden; es wird nichts gesendet und nichts empfangen.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let thunderbird: RunningThunderbird
let client: CalendarClient

const HOUR = 3_600_000
const mail = (id: string, subject: string, hoursAgo: number) => ({
  messageId: `${id}@example.com`,
  subject,
  from: 'Petra Keller <petra.keller@example.com>',
  date: new Date(Date.now() - hoursAgo * HOUR),
  body: `Guten Tag\r\n\r\n${subject}\r\n\r\nPetra Keller`,
})
const OFFER = mail('offerte-81', 'Offerte Dach', 2)
const INVOICE = mail('rechnung-82', 'Rechnung Gerüst', 3)
const AD = mail('werbung-83', 'Nur heute: Gerüste günstig', 4)
const NOTE = mail('notiz-84', 'Notiz zur Baustelle', 5)

async function openMenuAt(subject: string): Promise<void> {
  await client.showMail(subject)
  await client.pressCommandsShortcut()
  await client.waitFor('Fenster bei der Mail', () => client.isMailWindowOpen())
  await client.inMailWindow(() => client.waitForElements('.pal [role="option"]'))
}
const run = (label: string) =>
  client.inMailWindow(() =>
    client.page(
      `const line = [...content.document.querySelectorAll('.pal [role="option"]')]
        .find((entry) => entry.firstChild.textContent === ${JSON.stringify(label)});
      if (!line) throw new Error('Kein Befehl: ' + ${JSON.stringify(label)});
      line.click();`,
    ),
  )
const windowClosed = () =>
  client.waitFor('Fenster bei der Mail geschlossen', async () => !(await client.isMailWindowOpen()))
const composeOpen = (subject: string) =>
  client.waitFor(`Mail «${subject}» offen`, async () =>
    (await client.composeWindows()).some((entry) => entry.subject === subject),
  )
async function closeCompose(): Promise<void> {
  await client.closeComposeWindows()
  await client.waitFor('Fenster zu', async () => (await client.composeWindows()).length === 0)
}

beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new CalendarClient(thunderbird)
  await client.createCalendar('Arbeit', '#1f6feb')
  await client.addMailAccount()
  for (const entry of [OFFER, INVOICE, AD, NOTE]) await client.addMail(entry)
})
afterAll(async () => {
  await thunderbird?.stop()
})

describe('Antworten und Weiterleiten ohne Linus-Mail (K8.6)', () => {
  it('öffnet für «Antworten» Thunderbirds Fenster zum Verfassen', async () => {
    await openMenuAt(OFFER.subject)

    await run('Antworten')

    await composeOpen('Re: Offerte Dach')
    await windowClosed()
    expect(await client.composeWindows()).toMatchObject([{ to: OFFER.from }])
    await closeCompose()
  })

  it('öffnet für «Allen antworten» und «Weiterleiten» ebenfalls Thunderbirds Fenster', async () => {
    await openMenuAt(OFFER.subject)
    await run('Allen antworten')
    await composeOpen('Re: Offerte Dach')
    await closeCompose()

    await openMenuAt(OFFER.subject)
    await run('Weiterleiten')

    await composeOpen('Fwd: Offerte Dach')
    await windowClosed()
    await closeCompose()
  })
})

describe('Spam und Löschen (K8.6)', () => {
  it('legt die Mail mit «Löschen» in den Papierkorb, wie Thunderbirds eigener Befehl', async () => {
    expect(await client.mailState(INVOICE.messageId)).toEqual({ folder: 'Post', isJunk: false })
    await openMenuAt(INVOICE.subject)

    await run('Löschen')

    await windowClosed()
    await client.waitFor(
      'im Papierkorb',
      async () => (await client.mailState(INVOICE.messageId)).folder !== 'Post',
    )
    // Die anderen Mails bleiben, wo sie sind
    expect((await client.mailState(OFFER.messageId)).folder).toBe('Post')
    expect((await client.mailState(AD.messageId)).folder).toBe('Post')
  })

  it('kennzeichnet die Mail mit «Spam» als Spam', async () => {
    await openMenuAt(AD.subject)

    await run('Spam')

    await windowClosed()
    await client.waitFor('Spam', async () => (await client.mailState(AD.messageId)).isJunk)
    expect((await client.mailState(OFFER.messageId)).isJunk).toBe(false)
  })

  it('tut nichts und sagt es, wenn in Thunderbird inzwischen eine andere Mail gewählt ist', async () => {
    await openMenuAt(NOTE.subject)
    await client.showMail(OFFER.subject)

    await run('Löschen')

    const texts = await client.inMailWindow(() => client.waitForElements('.failed .emp'))
    expect(texts).toEqual([
      'Das liess sich an dieser Mail nicht ausführen. Ist sie in Thunderbird noch gewählt?',
    ])
    expect((await client.mailState(NOTE.messageId)).folder).toBe('Post')
    expect((await client.mailState(OFFER.messageId)).folder).toBe('Post')
    await client.screenshotMailWindow('mail-befehl-fehler.png')
    await client.inMailWindow(() => client.click('.failed [data-act="close"]'))
    await windowClosed()
  })
})
