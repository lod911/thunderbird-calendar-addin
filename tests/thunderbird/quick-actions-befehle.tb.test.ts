// Die Quick Actions von Linus-Mail im Befehlsmenü (Strg+Umschalt+P) von Linus-Kalender, mit dem
// echten Add-in: Aus dem kleinen Fenster verschieben sie, was im Hauptfenster dahinter markiert ist.
// Läuft nur, wenn LINUS_MAIL_DIST auf einen Build von Linus-Mail zeigt (dessen Ordner `dist`):
//   LINUS_MAIL_DIST=/pfad/zu/thunderbird-mail-addin/dist npx vitest run --project thunderbird quick-actions-befehle
import fs from 'node:fs'
import path from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

const MAIL_DIST = process.env.LINUS_MAIL_DIST ?? ''
const hasLinusMail = MAIL_DIST !== '' && fs.existsSync(path.join(MAIL_DIST, 'manifest.json'))
const MAIL_ID = 'mail-addin@lod911'
const POLL = { timeout: 20_000 }
const NAME = 'Ablegen'

let thunderbird: RunningThunderbird
let client: CalendarClient
let accounts: { local: string; test: string; localName: string; testName: string }

interface Line {
  label: string
  detail: string
  title: string
  isBlocked: boolean
}

const HELPERS = `
  const { MailServices } = ChromeUtils.importESModule('resource:///modules/MailServices.sys.mjs');
  const roots = {
    local: MailServices.accounts.localFoldersServer.rootFolder,
    test: MailServices.accounts.defaultAccount.incomingServer.rootFolder,
  };
  const folderOf = (where, name) => roots[where].getChildNamed(name);
  const mainWindows = () => [...Services.wm.getEnumerator('mail:3pane')];
  const paneOf = (index) => mainWindows()[index].document.getElementById('tabmail').currentAbout3Pane;
  const pause = (ms) => new Promise((resolve) => mainWindows()[0].setTimeout(resolve, ms));
`
const inThunderbird = <T>(body: string, args: unknown[] = []) =>
  client.chrome<T>(`${HELPERS}\n${body}`, args)

/** Legt einen Ordner mit Mails an; eine Antwort hängt als Thread an der ersten Mail */
const createFolder = (where: 'local' | 'test', name: string, subjects: string[], answers = 0) =>
  inThunderbird(
    `
    const [where, name, subjects, answers] = arguments;
    const folder = roots[where].QueryInterface(Ci.nsIMsgLocalMailFolder).createLocalSubfolder(name)
      .QueryInterface(Ci.nsIMsgLocalMailFolder);
    const all = [...subjects, ...Array.from({ length: answers }, (_, i) => 'Re: ' + subjects[0] + ' ' + i)];
    all.forEach((subject, i) => folder.addMessage([
      'Message-ID: <' + name + '-' + i + '@example.com>',
      'Date: ' + new Date(Date.UTC(2026, 0, 1, 8, i)).toUTCString(),
      'From: Anna Beispiel <anna@example.com>',
      'To: Ben Muster <ben.muster@example.com>',
      'Subject: ' + subject,
      ...(i >= subjects.length ? ['References: <' + name + '-0@example.com>'] : []),
      '', 'Text', ''].join('\\r\\n')));
    `,
    [where, name, subjects, answers],
  )

/** Zeigt den Ordner in einem Hauptfenster, Threads zugeklappt */
const openFolder = (where: 'local' | 'test', name: string, windowIndex = 0) =>
  inThunderbird(
    `
    const [where, name, index] = arguments;
    mainWindows()[index].document.getElementById('tabmail').switchToTab(0);
    const uri = folderOf(where, name).URI;
    for (let i = 0; i < 50 && paneOf(index)?.gViewWrapper === undefined; i++) await pause(200);
    const pane = paneOf(index);
    pane.displayFolder(uri);
    for (let i = 0; i < 50 && !(pane.gFolder?.URI === uri && pane.gDBView); i++) await pause(200);
    await pause(500);
    pane.gViewWrapper.showThreaded = true;
    pane.gDBView.doCommand(Ci.nsMsgViewCommandType.collapseAll);
    await pause(300);
    `,
    [where, name, windowIndex],
  )

const select = (subjects: string[], windowIndex = 0) =>
  inThunderbird(
    `
    const [subjects, index] = arguments;
    const { gDBView: view, threadTree } = paneOf(index);
    const rows = Array.from({ length: view.rowCount }, (_, row) => view.getMsgHdrAt(row).mime2DecodedSubject);
    const wanted = subjects.map((subject) => rows.indexOf(subject));
    if (wanted.includes(-1)) throw new Error('Nicht in der Liste: ' + rows.join());
    threadTree.selectedIndices = wanted;
    await pause(500);
    `,
    [subjects, windowIndex],
  )

const contents = (where: 'local' | 'test', name: string) =>
  inThunderbird<string[]>(
    `return [...folderOf(...arguments).messages].map((header) => header.mime2DecodedSubject).sort();`,
    [where, name],
  )

/** Stellt die Quick Actions um, auf demselben Weg wie der Dialog «Einstellungen» */
async function offer(targets: { account: string; folderPath: string }[]) {
  await client.openCalendarTab()
  await client.page(
    `const page = content.wrappedJSObject;
     const ask = async (message) => page.JSON.parse(page.JSON.stringify(
       await page.messenger.runtime.sendMessage(${JSON.stringify(MAIL_ID)}, page.JSON.parse(JSON.stringify(message)))));
     const { actions } = await ask({ type: 'quickActions' });
     for (const { id } of actions) await ask({ type: 'changeQuickActions', change: { kind: 'remove', id } });
     for (const { account, folderPath } of ${JSON.stringify(targets)}) {
       const draft = { name: ${JSON.stringify(NAME)}, color: '#1f6feb', accountId: account, folderPath };
       const answer = await ask({ type: 'changeQuickActions', change: { kind: 'add', draft } });
       if (answer.problem || answer.refused) throw new Error(JSON.stringify(answer));
     }`,
  )
}

async function openMenu() {
  await client.pressCommandsShortcut()
  await client.waitFor('kleines Fenster', () => client.isMailWindowOpen())
  await client.inMailWindow(() => client.waitForElements('.pal [role="option"]'))
}
const quickActions = () =>
  client.inMailWindow(() =>
    client.page<Line[]>(
      `return [...content.document.querySelectorAll('.pal .opt.qa')].map((line) => ({
        label: line.querySelector('.qn').textContent,
        detail: line.querySelector('span:last-child').textContent,
        title: line.title,
        isBlocked: line.getAttribute('aria-disabled') === 'true',
      }));`,
    ),
  )
const choose = (index: number) =>
  client.inMailWindow(() =>
    client.page(`content.document.querySelectorAll('.pal .opt.qa')[${index}].click();`),
  )
const target = () => client.inMailWindow(async () => (await client.texts('.pal .cx'))[0])
const windowClosed = () =>
  client.waitFor('kleines Fenster zu', async () => !(await client.isMailWindowOpen()))
const free = (detail: string): Line => ({
  label: `Quick Action: ${NAME}`,
  detail,
  title: '',
  isBlocked: false,
})
const setLinusMail = (isEnabled: boolean) =>
  client.chrome(
    `const { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs');
     const addon = await AddonManager.getAddonByID(arguments[0]);
     await (arguments[1] ? addon.enable() : addon.disable());`,
    [MAIL_ID, isEnabled],
  )

describe.skipIf(!hasLinusMail)('Quick Actions im Befehlsmenü, mit Linus-Mail', () => {
  beforeAll(async () => {
    thunderbird = await startThunderbird({ extraAddons: [MAIL_DIST] })
    client = new CalendarClient(thunderbird)
    await client.createCalendar('Arbeit', '#1f6feb')
    await client.addMailAccount()
    accounts = await inThunderbird(
      `const keyOf = (root) => MailServices.accounts.findAccountForServer(root.server).key;
       return { local: keyOf(roots.local), test: keyOf(roots.test),
         localName: roots.local.server.prettyName, testName: roots.test.server.prettyName };`,
    )
  }, 240_000)
  afterEach(async () => {
    await client.closePopups('?mail=')
    await client.closeSecondMainWindow()
  })
  afterAll(async () => {
    await thunderbird?.stop()
  })

  it('verschiebt mehrere markierte Mails, und «Rückgängig» holt sie in einem Schritt zurück', async () => {
    await createFolder('local', 'Post', ['Erste', 'Zweite', 'Dritte'], 2)
    await createFolder('local', 'Ablage', [])
    await createFolder('test', 'Ablage', [])
    await offer([
      { account: accounts.local, folderPath: '/Ablage' },
      { account: accounts.test, folderPath: '/Ablage' },
    ])
    await openFolder('local', 'Post')
    // Ein zugeklappter Thread zählt mit allen Mails darin
    await select(['Erste', 'Dritte'])

    await openMenu()

    expect(await target()).toBe('4 Mails markiert')
    await expect.poll(async () => (await quickActions()).length, POLL).toBe(2)
    // Zweimal derselbe Name: Das Konto sagt, welche gemeint ist
    const lines = await quickActions()
    expect(lines).toContainEqual(free(accounts.localName))
    expect(lines).toContainEqual({
      label: `Quick Action: ${NAME}`,
      detail: `Nur für Mails aus ${accounts.testName}`,
      title: `«${NAME}» geht nicht: Der Zielordner liegt in einem anderen Konto.`,
      isBlocked: true,
    })
    await client.screenshotMailWindow('quick-actions-befehle.png')
    await client.setDark(true)
    await client.screenshotMailWindow('quick-actions-befehle-dunkel.png')
    await client.setDark(false)

    await choose(lines.findIndex((line) => !line.isBlocked))

    await windowClosed()
    // Das «Re:» führt Thunderbird getrennt vom Betreff
    const moved = ['Dritte', 'Erste', 'Erste 0', 'Erste 1']
    await expect.poll(() => contents('local', 'Ablage'), POLL).toEqual(moved)
    expect(await contents('local', 'Post')).toEqual(['Zweite'])
    expect(await contents('test', 'Ablage')).toEqual([])

    await inThunderbird(`paneOf(0).threadTree.focus(); mainWindows()[0].goDoCommand('cmd_undo');`)
    await expect.poll(() => contents('local', 'Ablage'), POLL).toEqual([])
    expect(await contents('local', 'Post')).toEqual([...moved, 'Zweite'].sort())
  })

  it('ist bei Mails aus zwei Konten grau, nennt den Grund und tut nichts', async () => {
    await createFolder('local', 'Hier', ['Von hier'])
    await createFolder('test', 'Dort', ['Von dort'])
    await inThunderbird(
      `const { VirtualFolderHelper } =
         ChromeUtils.importESModule('resource:///modules/VirtualFolderWrapper.sys.mjs');
       VirtualFolderHelper.createNewVirtualFolder('Beide', roots.local,
         [folderOf('local', 'Hier'), folderOf('test', 'Dort')], 'ALL', false);`,
    )
    await openFolder('local', 'Beide')
    await select(['Von hier', 'Von dort'])

    await openMenu()
    await expect.poll(async () => (await quickActions()).length, POLL).toBe(2)

    const title = `«${NAME}» geht nicht: Die markierten Mails liegen in mehreren Konten.`
    const lines = await quickActions()
    expect(lines.map((line) => [line.isBlocked, line.title])).toEqual([
      [true, title],
      [true, title],
    ])
    expect(lines.map((line) => line.detail).sort()).toEqual(
      [accounts.localName, accounts.testName]
        .map((name) => `${name} · Mails aus mehreren Konten`)
        .sort(),
    )
    await client.screenshotMailWindow('quick-actions-befehle-grau.png')
    await choose(0)
    await choose(1)
    await new Promise((resolve) => setTimeout(resolve, 1000))
    expect(await client.isMailWindowOpen()).toBe(true)
    expect(await contents('local', 'Hier')).toEqual(['Von hier'])
    expect(await contents('test', 'Dort')).toEqual(['Von dort'])
  })

  it('verschiebt nichts, wenn im Hauptfenster inzwischen etwas anderes markiert ist', async () => {
    await createFolder('local', 'Wechsel', ['Gemeint', 'Nicht gemeint'])
    await openFolder('local', 'Wechsel')
    await select(['Gemeint'])
    await openMenu()
    await expect.poll(async () => (await quickActions()).length, POLL).toBe(2)
    const lines = await quickActions()

    await select(['Nicht gemeint'])
    await choose(lines.findIndex((line) => !line.isBlocked))

    const [message] = await client.inMailWindow(() => client.waitForElements('.failed .emp'))
    expect(message).toBe(`«${NAME}» geht nicht: Inzwischen ist etwas anderes markiert.`)
    expect(await contents('local', 'Wechsel')).toEqual(['Gemeint', 'Nicht gemeint'])
    expect(await contents('local', 'Ablage')).toEqual([])
  })

  it('verschiebt nie eine andere Mail als die in der Kopfzeile, auch wenn die Markierung beim Öffnen wechselt', async () => {
    await createFolder('local', 'Öffnen', ['Kopfzeile', 'Danach'])
    await openFolder('local', 'Öffnen')
    await select(['Kopfzeile'])
    // Wie nach «Löschen» und sofort Strg+Umschalt+P: Das kleine Fenster steht noch nicht
    await inThunderbird(
      `const onOpen = { observe() {
         Services.obs.removeObserver(onOpen, 'domwindowopened');
         const { gDBView: view, threadTree } = paneOf(0);
         const rows = Array.from({ length: view.rowCount }, (_, row) => view.getMsgHdrAt(row).mime2DecodedSubject);
         threadTree.selectedIndices = [rows.indexOf('Danach')];
       } };
       Services.obs.addObserver(onOpen, 'domwindowopened');`,
    )

    await openMenu()
    await expect.poll(async () => (await quickActions()).length, POLL).toBe(2)

    expect(await target()).toBe('Mail: Kopfzeile')
    const lines = await quickActions()
    expect(lines.map(({ isBlocked, detail, title }) => [isBlocked, detail, title])).toEqual(
      lines.map(() => [
        true,
        'Andere Mails markiert',
        `«${NAME}» geht nicht: Inzwischen ist etwas anderes markiert.`,
      ]),
    )
    await choose(0)
    await choose(1)
    await new Promise((resolve) => setTimeout(resolve, 1000))
    expect(await contents('local', 'Öffnen')).toEqual(['Danach', 'Kopfzeile'])
    expect(await contents('local', 'Ablage')).toEqual([])
  })

  it('gilt bei zwei Hauptfenstern für das, aus dem das Menü kam', async () => {
    await createFolder('local', 'Zwei', ['Links', 'Rechts'])
    await openFolder('local', 'Zwei')
    await select(['Links'])
    await client.openSecondMainWindow()
    await openFolder('local', 'Zwei', 1)
    await select(['Rechts'], 1)
    const isSecondInFront = await inThunderbird<boolean>(
      `mainWindows()[1].focus(); await pause(300);
       return Services.wm.getMostRecentWindow('mail:3pane') === mainWindows()[1];`,
    )
    expect(isSecondInFront).toBe(true)

    await openMenu()
    await expect.poll(async () => (await quickActions()).length, POLL).toBe(2)
    await choose((await quickActions()).findIndex((line) => !line.isBlocked))

    await windowClosed()
    await expect.poll(() => contents('local', 'Ablage'), POLL).toEqual(['Rechts'])
    expect(await contents('local', 'Zwei')).toEqual(['Links'])
  })

  it('wirkt auch auf eine Mail, die in ihrer eigenen Lasche steht', async () => {
    await createFolder('local', 'Lasche', ['In der Lasche', 'In der Liste'])
    await inThunderbird(
      `const tabmail = mainWindows()[0].document.getElementById('tabmail');
       const header = [...folderOf('local', 'Lasche').messages]
         .find(({ mime2DecodedSubject }) => mime2DecodedSubject === 'In der Lasche');
       tabmail.openTab('mailMessageTab', { messageURI: header.folder.getUriForMsg(header) });
       for (let i = 0; i < 50 && !tabmail.currentAboutMessage?.gMessage; i++) await pause(200);
       await pause(500);`,
    )

    await openMenu()
    expect(await target()).toBe('Mail: In der Lasche')
    await expect.poll(async () => (await quickActions()).length, POLL).toBe(2)
    await choose((await quickActions()).findIndex((line) => !line.isBlocked))

    await windowClosed()
    await expect.poll(() => contents('local', 'Lasche'), POLL).toEqual(['In der Liste'])
  })

  it('ist in einer Lasche ohne Mails grau', async () => {
    await client.openCalendarTab()
    await client.pressCommandsShortcut('page')
    await client.waitForElements('.pal .opt.qa')
    const details = await client.page<string[]>(
      `return [...content.document.querySelectorAll('.pal .opt.qa')]
        .map((line) => line.getAttribute('aria-disabled') + ' ' + line.lastChild.textContent);`,
    )
    expect(details.sort()).toEqual(
      [accounts.localName, accounts.testName]
        .map((name) => `true ${name} · Keine Mail markiert`)
        .sort(),
    )
    await client.page(
      `content.document.querySelector('.pal input.q').dispatchEvent(
        new content.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));`,
    )
  })

  it('verschiebt mit Enter erst, wenn eine Zeile gewählt ist: mit dem Pfeil oder durch Tippen', async () => {
    await createFolder('local', 'Enter', ['Zuerst', 'Danach', 'Getippt'])
    await openFolder('local', 'Enter')
    await select(['Zuerst'])
    await openMenu()
    await expect.poll(async () => (await quickActions()).length, POLL).toBe(2)
    await choose((await quickActions()).findIndex((line) => !line.isBlocked))
    await windowClosed()
    await expect.poll(() => contents('local', 'Enter'), POLL).toEqual(['Danach', 'Getippt'])
    const press = (key: string) =>
      client.inMailWindow(() =>
        client.page(
          `content.document.querySelector('.pal input.q').dispatchEvent(
             new content.KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true, cancelable: true }));`,
        ),
      )
    /** Die oberste Zeile des Menüs und die gewählten Zeilen */
    const state = () =>
      client.inMailWindow(() =>
        client.page<{ group: string; top: string; isTopFree: boolean; chosen: string[] }>(
          `const doc = content.document;
           const top = doc.querySelector('.pal [role="option"]');
           return {
             group: doc.querySelector('.pal .list .grp')?.textContent ?? '',
             top: top?.querySelector('.qn')?.textContent ?? '',
             isTopFree: top?.getAttribute('aria-disabled') !== 'true',
             chosen: [...doc.querySelectorAll('.pal [aria-selected="true"]')].map((line) => line.id),
           };`,
        ),
      )

    // Die eben verwendete Quick Action steht jetzt zuoberst, bereit für die nächste Mail
    await select(['Danach'])
    await openMenu()
    await expect.poll(async () => (await quickActions()).length, POLL).toBe(2)
    await expect.poll(state, POLL).toEqual({
      group: 'Zuletzt verwendet',
      top: `Quick Action: ${NAME}`,
      isTopFree: true,
      chosen: [],
    })

    await press('Enter')
    await new Promise((resolve) => setTimeout(resolve, 1500))
    expect(await client.isMailWindowOpen()).toBe(true)
    expect(await contents('local', 'Enter')).toEqual(['Danach', 'Getippt'])
    expect((await state()).chosen).toEqual([])

    await press('ArrowDown')
    await expect.poll(async () => (await state()).chosen, POLL).toEqual(['lk-command-0'])
    await press('Enter')

    await windowClosed()
    await expect.poll(() => contents('local', 'Enter'), POLL).toEqual(['Getippt'])

    // Getippt: Die oberste ist sofort gewählt; die gesperrte des anderen Kontos steht darunter
    await select(['Getippt'])
    await openMenu()
    await expect.poll(async () => (await quickActions()).length, POLL).toBe(2)
    await client.inMailWindow(() => client.fill('.pal input.q', NAME))
    await expect.poll(state, POLL).toEqual({
      group: '',
      top: `Quick Action: ${NAME}`,
      isTopFree: true,
      chosen: ['lk-command-0'],
    })
    await press('Enter')

    await windowClosed()
    await expect.poll(() => contents('local', 'Enter'), POLL).toEqual([])
  })

  it('ohne Linus-Mail geht das Menü ebenso auf, nur ohne diese Zeilen', async () => {
    await setLinusMail(false)
    await openFolder('local', 'Zwei')
    await select(['Links'])

    await openMenu()

    await new Promise((resolve) => setTimeout(resolve, 1000))
    expect(await quickActions()).toEqual([])
    expect(await target()).toBe('Mail: Links')
    await setLinusMail(true)
  })
})
