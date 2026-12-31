// Die Quick Actions von Linus-Mail in den Einstellungen von Linus-Kalender, mit dem echten Add-in:
// Was der User hier anlegt, steht danach in «Symbolleiste anpassen». Läuft nur, wenn
// LINUS_MAIL_DIST auf einen Build von Linus-Mail zeigt (dessen Ordner `dist`):
//   LINUS_MAIL_DIST=/pfad/zu/thunderbird-mail-addin/dist npx vitest run --project thunderbird linus-quick-actions
import fs from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

const MAIL_DIST = process.env.LINUS_MAIL_DIST ?? ''
const hasLinusMail = MAIL_DIST !== '' && fs.existsSync(path.join(MAIL_DIST, 'manifest.json'))
const MAIL_ID = 'mail-addin@lod911'
const DIALOG = '[role="dialog"].setd'
const TAB = `${DIALOG} #settings-tab-editor-quick-actions`
const POLL = { timeout: 20_000 }
/** So viele Ordner reisen in jeder Antwort mit */
const FOLDERS = 1500

let thunderbird: RunningThunderbird
let client: CalendarClient
let accountId: string

/** Die Knöpfe, die Thunderbird in «Symbolleiste anpassen» anbietet, nach ihrer Kennung */
const offered = () =>
  client.chrome<string[]>(
    `const { default: items } =
       ChromeUtils.importESModule('resource:///modules/CustomizableItemsDetails.mjs');
     return items.map(({ id }) => id).filter((id) => id.startsWith('mail-addin-action-'));`,
  )
const setLinusMail = (isEnabled: boolean) =>
  client.chrome(
    `const { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs');
     const addon = await AddonManager.getAddonByID(arguments[0]);
     await (arguments[1] ? addon.enable() : addon.disable());`,
    [MAIL_ID, isEnabled],
  )
const rows = () => client.texts(`${DIALOG} [data-account="${accountId}"] .qa .t`)
const errors = () => client.texts(`${DIALOG} .qad [role="alert"]`)

/** Öffnet den kleinen Dialog und füllt ihn aus, ohne zu speichern */
async function fillDialog(name: string, folder: string) {
  await client.waitForElements(`${DIALOG} [data-add="${accountId}"]`)
  await client.click(`${DIALOG} [data-add="${accountId}"]`)
  await client.waitForElements('.qad .qname')
  await client.fill('.qad .qname', name)
  await client.fill('.qad .qfind', folder)
  await client.waitForElements(`.qad [role="treeitem"][data-path="/${folder}"]`)
  await client.click(`.qad [role="treeitem"][data-path="/${folder}"]`)
}

describe.skipIf(!hasLinusMail)('Quick Actions von Linus-Mail in Linus-Kalender', () => {
  beforeAll(async () => {
    thunderbird = await startThunderbird({ extraAddons: [MAIL_DIST] })
    client = new CalendarClient(thunderbird)
    await client.createCalendar('Arbeit', '#1f6feb')
    await client.addMailAccount()
    accountId = await client.chrome<string>(
      `const { MailServices } = ChromeUtils.importESModule('resource:///modules/MailServices.sys.mjs');
       const account = MailServices.accounts.defaultAccount;
       const root = account.incomingServer.rootFolder.QueryInterface(Ci.nsIMsgLocalMailFolder);
       root.createLocalSubfolder('Belege');
       for (let index = 0; index < arguments[0]; index += 1) {
         root.createLocalSubfolder('Kunde ' + index);
       }
       return account.key;`,
      [FOLDERS],
      120_000,
    )
    await client.openCalendarTab()
    await client.click('.tb [data-act="settings"]')
    await client.waitForElements(TAB)
  }, 240_000)
  afterAll(async () => {
    await thunderbird?.stop()
  })

  it('stehen in der Gruppe von Linus-Mail, gleich wie dort', async () => {
    expect(await client.texts(`${DIALOG} .setn .grp`)).toEqual(['Linus-Kalender', 'Linus-Mail'])
    expect(await client.texts(`${DIALOG} .setn .subgrp`)).toEqual(['Linus-Editor'])
    expect((await client.texts(`${DIALOG} .setn [role="tab"]`)).slice(-2)).toEqual([
      'Quick Actions',
      'Über',
    ])
  })

  it('legt eine an, und Thunderbird bietet ihren Knopf sofort an', async () => {
    expect(await offered()).toEqual([])
    await client.click(TAB)
    await fillDialog('Belege ablegen', 'Belege')
    await client.click('.qad [data-act="save"]')

    await expect.poll(rows, POLL).toEqual(['Belege ablegenBelege'])
    await expect.poll(async () => (await offered()).length, POLL).toBe(1)
  })

  it('behält die Eingaben, solange Linus-Mail ausgeschaltet ist, und speichert danach', async () => {
    await fillDialog('Kunde', 'Kunde 1499')
    await setLinusMail(false)
    await client.click('.qad [data-act="save"]')
    await expect
      .poll(errors, POLL)
      .toEqual(['Linus-Mail antwortet gerade nicht. Versuche es nochmals.'])
    expect(await client.values('.qad .qname')).toEqual(['Kunde'])

    await setLinusMail(true)
    // Bis der Hintergrund von Linus-Mail wieder zuhört, bleibt die Meldung
    await client.waitFor('gespeichert', async () => {
      await client.click('.qad [data-act="save"]')
      await new Promise((resolve) => setTimeout(resolve, 500))
      return (await rows()).length === 2
    })
    expect(await rows()).toEqual(['Belege ablegenBelege', 'KundeKunde 1499'])
    await expect.poll(async () => (await offered()).length, POLL).toBe(2)
  })

  it('löscht und holt zurück; der Knopf geht und kommt mit', async () => {
    const before = await offered()
    await client.click(`${DIALOG} [data-account="${accountId}"] [data-remove]`)
    await expect.poll(async () => (await offered()).length, POLL).toBe(1)
    await client.screenshot('quick-actions-geloescht.png')

    await client.click(`${DIALOG} .qas [data-act="undo"]`)
    await expect.poll(offered, POLL).toEqual(before)
    expect(await rows()).toEqual(['Belege ablegenBelege', 'KundeKunde 1499'])
    await client.setDark(true)
    await client.screenshot('quick-actions-dunkel.png')
    await client.setDark(false)
  })

  it('ohne Linus-Mail fehlt die Gruppe, alles andere geht wie bisher', async () => {
    await setLinusMail(false)
    await client.click(`${DIALOG} [data-act="close"]`)
    await client.click('.tb [data-act="settings"]')
    await client.waitForElements(`${DIALOG} [role="tab"]`)
    // Eine Antwort käme nach wenigen Millisekunden
    await new Promise((resolve) => setTimeout(resolve, 1000))
    expect(await client.texts(`${DIALOG} .setn .grp`)).toEqual(['Linus-Kalender'])
    await setLinusMail(true)
  })
})
