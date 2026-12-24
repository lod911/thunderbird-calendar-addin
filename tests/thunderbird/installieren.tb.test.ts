import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import pkg from '../../package.json'
import { packXpi } from '../../scripts/pack-xpi'
import { CalendarClient } from './calendar-client'
import { ADDON_DIR, ARTIFACTS_DIR, type RunningThunderbird, startThunderbird } from './thunderbird'

let thunderbird: RunningThunderbird | null = null

afterEach(async () => {
  await thunderbird?.stop()
  thunderbird = null
})

describe('Installation in Thunderbird', () => {
  it('lädt den Build aus dist/ als temporäres Add-in', async () => {
    thunderbird = await startThunderbird()
    const client = new CalendarClient(thunderbird)

    expect(Number.parseInt(thunderbird.version, 10)).toBeGreaterThanOrEqual(153)
    expect(await client.addon()).toEqual({
      version: pkg.version,
      isActive: true,
      isTemporary: true,
    })
  })

  it('installiert die gepackte .xpi', async () => {
    const xpi = path.join(ARTIFACTS_DIR, `installieren-${process.pid}.xpi`)
    await packXpi(ADDON_DIR, xpi)
    thunderbird = await startThunderbird({ loadDevBuild: false })
    const client = new CalendarClient(thunderbird)

    await thunderbird.marionette.send('Addon:Install', { path: xpi, temporary: false })

    expect(await client.addon()).toEqual({
      version: pkg.version,
      isActive: true,
      isTemporary: false,
    })
  })
})
