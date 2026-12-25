// Nach dem Veröffentlichen: Die erste verteilte Fassung (0.1.0) holt sich die neueste Version von
// der Seite «Releases», so wie Thunderbird es im Alltag macht. Braucht Netz und ein Release,
// darum nur auf Wunsch:
//   TB_RELEASE_CHECK=1 npx vitest run --project thunderbird tests/thunderbird/release-update
// Braucht artifacts/thunderbird-calendar-addin-0.1.0.xpi (liegt nicht im Repository).
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import pkg from '../../package.json'
import { xpiFileName } from '../../scripts/pack-xpi'
import { releasesToChangelog } from '../../src/core/changelog/changelog'
import { CalendarClient } from './calendar-client'
import { ARTIFACTS_DIR, type RunningThunderbird, startThunderbird } from './thunderbird'

// Andere Ausgangsfassung, z. B. um ein neues Recht zu prüfen: TB_RELEASE_FROM=1.2.0
const FROM = process.env.TB_RELEASE_FROM ?? '0.1.0'
const RELEASES = 'https://api.github.com/repos/lod911/thunderbird-calendar-addin/releases'
const OLD_BUTTONS = ['#calendarButton', '#tasksButton']

describe.skipIf(!process.env.TB_RELEASE_CHECK)('Release und Update aus dem Netz', () => {
  let thunderbird: RunningThunderbird
  let client: CalendarClient

  beforeAll(async () => {
    thunderbird = await startThunderbird({ loadDevBuild: false })
    client = new CalendarClient(thunderbird)
    // Nur hier mit Netz: Thunderbird ruft updates.json und die .xpi von GitHub ab
    await client.chrome('Services.io.offline = false;')
    await thunderbird.marionette.send('Addon:Install', {
      path: path.join(ARTIFACTS_DIR, '..', xpiFileName(pkg.name, FROM)),
      temporary: false,
    })
  })
  afterAll(async () => {
    await thunderbird?.stop()
  })

  it(`holt von ${FROM} aus die Version ${pkg.version} und übernimmt ohne Neustart`, async () => {
    expect(await client.addon()).toEqual({ version: FROM, isActive: true, isTemporary: false })

    // Wie der tägliche Abgleich von Thunderbird im Hintergrund
    await client.chrome(`
      Services.prefs.setBoolPref('extensions.update.enabled', true);
      const { AddonManagerPrivate } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs');
      AddonManagerPrivate.backgroundUpdateCheck();
    `)

    await expect
      .poll(async () => (await client.addon())?.version, { timeout: 90_000, interval: 1_000 })
      .toBe(pkg.version)
    expect((await client.addon())?.isActive).toBe(true)
    await expect.poll(() => client.shownInMainWindows(OLD_BUTTONS)).toEqual([[false, false]])
    await client.openCalendarTab()
    expect(await client.isCalendarTabShown()).toBe(true)
  }, 150_000)

  it('liefert der Lasche «Change-Log» die veröffentlichten Versionen', async () => {
    const response = await fetch(RELEASES, { headers: { Accept: 'application/vnd.github+json' } })
    expect(response.ok).toBe(true)

    const published = releasesToChangelog(await response.json())

    expect(published[0]?.version).toBe(pkg.version)
    expect(published[0]?.changes.length).toBeGreaterThan(0)
  })
})
