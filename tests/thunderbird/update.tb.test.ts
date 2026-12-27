// Vor dem Veröffentlichen: das Update von der ersten verteilten Fassung (0.1.0) auf die eben
// gepackte .xpi, so wie Thunderbird es täglich selbst macht. Eine nachgestellte Ablage auf
// diesem Rechner liefert updates.json und die .xpi; ins Netz geht nichts. Nur auf Wunsch:
//   npm run pack-xpi && TB_UPDATE=1 npx vitest run --project thunderbird tests/thunderbird/update
// Braucht artifacts/thunderbird-calendar-addin-0.1.0.xpi (liegt nicht im Repository).
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import pkg from '../../package.json'
import { xpiFileName } from '../../scripts/pack-xpi'
import { addRelease, readXpiManifest } from '../../scripts/update-manifest'
import { CalendarClient } from './calendar-client'
import { ADDON_ID, ARTIFACTS_DIR, type RunningThunderbird, startThunderbird } from './thunderbird'

const FROM = '0.1.0'
const XPI_DIR = path.join(ARTIFACTS_DIR, '..')
const OLD_BUTTONS = ['#calendarButton', '#tasksButton']

describe.skipIf(!process.env.TB_UPDATE)(`Update von ${FROM} auf ${pkg.version}`, () => {
  let thunderbird: RunningThunderbird
  let client: CalendarClient
  let server: http.Server

  beforeAll(async () => {
    const next = fs.readFileSync(path.join(XPI_DIR, xpiFileName(pkg.name, pkg.version)))
    let base = ''
    server = http.createServer((request, response) => {
      if (request.url === '/updates.json') {
        const updates = addRelease(
          { addons: {} },
          {
            manifest: readXpiManifest(next),
            updateLink: `${base}/neu.xpi`,
            sha256: createHash('sha256').update(next).digest('hex'),
          },
        )
        response.setHeader('Content-Type', 'application/json')
        response.end(JSON.stringify(updates))
      } else if (request.url === '/neu.xpi') {
        response.setHeader('Content-Type', 'application/x-xpinstall')
        response.end(next)
      } else {
        response.statusCode = 404
        response.end()
      }
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`

    // Die alte Fassung fragt die nachgestellte Ablage statt der echten
    const files = unzipSync(fs.readFileSync(path.join(XPI_DIR, xpiFileName(pkg.name, FROM))))
    const manifest = JSON.parse(strFromU8(files['manifest.json'] as Uint8Array))
    manifest.browser_specific_settings.gecko.update_url = `${base}/updates.json`
    files['manifest.json'] = strToU8(JSON.stringify(manifest))
    const old = path.join(ARTIFACTS_DIR, `update-von-${FROM}-${process.pid}.xpi`)
    fs.writeFileSync(old, zipSync(files))

    thunderbird = await startThunderbird({ loadDevBuild: false })
    client = new CalendarClient(thunderbird)
    await client.chrome(`
      Services.prefs.setBoolPref('extensions.checkUpdateSecurity', false);
      Services.io.offline = false;
    `)
    await thunderbird.marionette.send('Addon:Install', { path: old, temporary: false })
  })
  afterAll(async () => {
    await thunderbird?.stop()
    await new Promise((resolve) => server?.close(resolve))
  })

  const permissions = () =>
    client.chrome<string[]>(
      `const { extension } = WebExtensionPolicy.getByID(arguments[0]);
       return [...(extension.manifest.permissions ?? [])].sort();`,
      [ADDON_ID],
    )
  /** Stimmte zu, falls Thunderbird fragte (Punkt am Menü ☰), und nennt, wonach */
  const accept = () =>
    client.chrome<string[]>(`
      const { ExtensionsUI } = ChromeUtils.importESModule('resource:///modules/ExtensionsUI.sys.mjs');
      const waiting = [...ExtensionsUI.updates];
      for (const info of waiting) {
        ExtensionsUI.updates.delete(info);
        info.resolve();
      }
      return waiting.flatMap((info) => info.strings.msgs);
    `)

  it('baut sich ohne Rückfrage ein und läuft ohne Neustart, mit der Übernahme', async () => {
    expect(await client.addon()).toEqual({ version: FROM, isActive: true, isTemporary: false })
    expect(await permissions()).toEqual(['storage'])
    expect(await client.shownInMainWindows(OLD_BUTTONS)).toEqual([[true, true]])

    await client.chrome(`
      Services.prefs.setBoolPref('extensions.update.enabled', true);
      const { AddonManagerPrivate } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs');
      AddonManagerPrivate.backgroundUpdateCheck();
    `)
    const asked: string[] = []
    await expect
      .poll(
        async () => {
          asked.push(...(await accept()))
          return (await client.addon())?.version
        },
        { timeout: 60_000, interval: 1_000 },
      )
      .toBe(pkg.version)

    // Thunderbird fragt beim Update nicht nach den neuen Rechten: Schon die alte Fassung hat
    // über ihr Experiment vollen Zugriff (ExtensionsUI, «already has full access»).
    expect(asked).toEqual([])
    expect(await client.addon()).toEqual({
      version: pkg.version,
      isActive: true,
      isTemporary: false,
    })
    expect(await permissions()).toEqual([
      'addressBooks',
      'compose',
      'menus',
      'messagesRead',
      'scripting',
      'storage',
    ])
    await expect.poll(() => client.shownInMainWindows(OLD_BUTTONS)).toEqual([[false, false]])
    await client.openCalendarTab()
    expect(await client.isCalendarTabShown()).toBe(true)
  }, 120_000)
})
