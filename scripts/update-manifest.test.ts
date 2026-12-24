import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  addRelease,
  type Release,
  readXpiManifest,
  releaseAssetUrl,
  type UpdatesJson,
} from './update-manifest'

const ID = 'calendar-addin@lod911'
const DOWNLOAD = 'https://github.com/lod911/thunderbird-calendar-addin/releases/download'

function xpi(manifest: object): Uint8Array {
  return zipSync({ 'manifest.json': strToU8(JSON.stringify(manifest)) })
}

const manifest = (version: string) => ({
  version,
  browser_specific_settings: { gecko: { id: ID, strict_min_version: '153.0' } },
})

describe('readXpiManifest', () => {
  it('liest Kennung, Version und Mindestversion aus der .xpi', () => {
    expect(readXpiManifest(xpi(manifest('0.0.1')))).toEqual({
      id: ID,
      version: '0.0.1',
      strictMinVersion: '153.0',
    })
  })

  it('meldet eine .xpi ohne Kennung verständlich', () => {
    expect(() => readXpiManifest(xpi({ version: '0.0.1' }))).toThrow(/gecko.*id/i)
  })
})

describe('addRelease', () => {
  const release = (version: string): Release => ({
    manifest: { id: ID, version, strictMinVersion: '153.0' },
    updateLink: releaseAssetUrl(DOWNLOAD, version, `thunderbird-calendar-addin-${version}.xpi`),
    sha256: 'ab'.repeat(32),
  })

  it('legt den Eintrag im Format von Thunderbird an', () => {
    const result = addRelease({ addons: {} }, release('0.0.1'))

    expect(result).toEqual({
      addons: {
        [ID]: {
          updates: [
            {
              version: '0.0.1',
              update_link: `${DOWNLOAD}/v0.0.1/thunderbird-calendar-addin-0.0.1.xpi`,
              update_hash: `sha256:${'ab'.repeat(32)}`,
              applications: { gecko: { strict_min_version: '153.0' } },
            },
          ],
        },
      },
    })
  })

  it('hängt neue Versionen an und behält ältere', () => {
    const before = addRelease({ addons: {} }, release('0.0.1'))

    const after = addRelease(before, release('0.0.2'))

    expect(after.addons[ID]?.updates.map((u) => u.version)).toEqual(['0.0.1', '0.0.2'])
  })

  it('ersetzt denselben Versionseintrag statt ihn doppelt zu führen', () => {
    const before: UpdatesJson = addRelease({ addons: {} }, release('0.0.1'))

    const after = addRelease(before, { ...release('0.0.1'), sha256: 'cd'.repeat(32) })

    expect(after.addons[ID]?.updates).toHaveLength(1)
    expect(after.addons[ID]?.updates[0]?.update_hash).toBe(`sha256:${'cd'.repeat(32)}`)
  })
})
