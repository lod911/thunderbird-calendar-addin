// V178, V179: Die Übernahme gilt nach jedem Start von Thunderbird von selbst wieder, auch ohne
// offene Seite von Linus-Kalender. Im Profil steht nichts: Wird das Add-in bei geschlossenem
// Thunderbird entfernt, ist alles Alte wieder da.
import fs from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { packXpi } from '../../scripts/pack-xpi'
import { CalendarClient } from './calendar-client'
import {
  ADDON_DIR,
  ADDON_ID,
  ARTIFACTS_DIR,
  type RunningThunderbird,
  startThunderbird,
} from './thunderbird'

let thunderbird: RunningThunderbird
let client: CalendarClient
let profileDir: string

const OLD = ['#calendarButton', '#tasksButton']
const PREFS = ['calendar.alarms.show', 'calendar.itip.showImipBar']
const SESSION_STORE = 'resource:///modules/SessionStoreManager.sys.mjs'

const oldHidden = async () => (await client.shownInMainWindows(OLD))[0]?.every((shown) => !shown)
async function restart(): Promise<void> {
  await thunderbird.stop()
  thunderbird = await startThunderbird({ loadDevBuild: false, profileDir })
  client = new CalendarClient(thunderbird)
}

beforeAll(async () => {
  const xpi = path.join(ARTIFACTS_DIR, `neustart-${process.pid}.xpi`)
  await packXpi(ADDON_DIR, xpi)
  thunderbird = await startThunderbird({ loadDevBuild: false })
  client = new CalendarClient(thunderbird)
  profileDir = thunderbird.profileDir
  await thunderbird.marionette.send('Addon:Install', { path: xpi, temporary: false })
})
afterAll(async () => {
  await thunderbird?.stop()
})

describe('Die Übernahme über Neustarts hinweg (V178, V179)', () => {
  it('gilt nach der Installation, ohne dass eine Seite von Linus-Kalender offen ist', async () => {
    await client.waitFor('Altes ausgeblendet', oldHidden)

    expect(await client.calendarTabCount()).toBe(0)
    expect(await client.boolPrefs(PREFS)).toEqual([
      { value: false, isSetByUser: false },
      { value: false, isSetByUser: false },
    ])
  })

  it('gilt nach einem Neustart von selbst wieder', async () => {
    await restart()

    await client.waitFor('Altes ausgeblendet', oldHidden)

    expect(await client.addon()).toMatchObject({ isActive: true, isTemporary: false })
    expect(await client.calendarTabCount()).toBe(0)
    expect(await client.boolPrefs(PREFS)).toEqual([
      { value: false, isSetByUser: false },
      { value: false, isSetByUser: false },
    ])
  })

  it('führt nach dem Neustart in Linus-Kalender, wenn etwas den alten Kalender öffnen will', async () => {
    await client.openOldTab('calendar')

    await client.waitFor('Kalender-Tab', async () => (await client.calendarTabCount()) === 1)
    expect(await client.oldTabs()).toEqual([])
  })

  it('ersetzt einen alten Kalender-Tab, den Thunderbird beim Start wiederherstellt', async () => {
    await client.closeCalendarTab()
    // Ein alter Tab aus der Zeit vor der Übernahme: an der Umleitung vorbei geöffnet und gemerkt
    const saved = await client.chrome<string>(
      `const win = Services.wm.getMostRecentWindow('mail:3pane');
       const tabmail = win.document.getElementById('tabmail');
       Object.getPrototypeOf(tabmail).openTab.call(tabmail, 'calendar', {});
       const { SessionStoreManager } = ChromeUtils.importESModule(${JSON.stringify(SESSION_STORE)});
       SessionStoreManager._saveState();
       // Thunderbird schreibt die Sitzung sonst erst nach einer Wartezeit
       await SessionStoreManager.store._save();
       const file = Services.dirsvc.get('ProfD', Ci.nsIFile);
       file.append('session.json');
       return await IOUtils.readUTF8(file.path);`,
    )
    expect(await client.oldTabs()).toEqual(['calendar'])
    expect(saved).toContain('"mode":"calendar"')

    await restart()

    await client.waitFor('Altes ausgeblendet', oldHidden)
    await client.waitFor('Kalender-Tab', async () => (await client.calendarTabCount()) === 1)
    expect(await client.oldTabs()).toEqual([])
  })

  it('lässt nichts zurück, wenn das Add-in bei geschlossenem Thunderbird entfernt wird', async () => {
    await thunderbird.stop()
    fs.rmSync(path.join(profileDir, 'extensions', `${ADDON_ID}.xpi`))
    thunderbird = await startThunderbird({ loadDevBuild: false, profileDir })
    client = new CalendarClient(thunderbird)

    expect(await client.addon()).toBeNull()
    expect(await client.shownInMainWindows(OLD)).toEqual([[true, true]])
    expect(await client.boolPrefs(PREFS)).toEqual([
      { value: true, isSetByUser: false },
      { value: true, isSetByUser: false },
    ])
    expect(await client.savedPrefsFile()).not.toMatch(/calendar\.alarms\.show|showImipBar/)
  })
})
