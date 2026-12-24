import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { unzipSync } from 'fflate'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { packXpi, xpiFileName } from './pack-xpi'

let sandbox: string
let dist: string
let xpi: string

beforeEach(() => {
  sandbox = mkdtempSync(join(tmpdir(), 'pack-xpi-'))
  dist = join(sandbox, 'dist')
  xpi = join(sandbox, 'out', 'addin.xpi')
  mkdirSync(join(dist, '_locales/de'), { recursive: true })
  writeFileSync(join(dist, 'manifest.json'), '{"version":"0.0.0"}')
  writeFileSync(join(dist, '_locales/de/messages.json'), '{}')
})

afterEach(() => {
  rmSync(sandbox, { recursive: true, force: true })
})

const entriesOf = (path: string) => unzipSync(readFileSync(path))

describe('packXpi', () => {
  it('legt manifest.json an die Wurzel des Archivs', async () => {
    await packXpi(dist, xpi)

    expect(new TextDecoder().decode(entriesOf(xpi)['manifest.json'])).toBe('{"version":"0.0.0"}')
  })

  it('übernimmt Unterordner mit Schrägstrich als Trennzeichen', async () => {
    await packXpi(dist, xpi)

    expect(Object.keys(entriesOf(xpi))).toContain('_locales/de/messages.json')
  })

  it('veröffentlicht keine Source Maps (Quellcode) und keinen Verweis darauf', async () => {
    writeFileSync(join(dist, 'background.js'), 'run()\n//# sourceMappingURL=background.js.map')
    writeFileSync(join(dist, 'background.js.map'), '{"sourcesContent":["geheim"]}')

    await packXpi(dist, xpi)

    const entries = entriesOf(xpi)
    expect(Object.keys(entries)).not.toContain('background.js.map')
    expect(new TextDecoder().decode(entries['background.js'])).toBe('run()')
  })

  it('lässt versteckte Dateien weg', async () => {
    writeFileSync(join(dist, '.DS_Store'), '')

    await packXpi(dist, xpi)

    expect(Object.keys(entriesOf(xpi))).not.toContain('.DS_Store')
  })

  it('verweigert einen Build ohne manifest.json', async () => {
    rmSync(join(dist, 'manifest.json'))

    await expect(packXpi(dist, xpi)).rejects.toThrow(/npm run build/)
  })
})

describe('xpiFileName', () => {
  it('setzt Paketname und Version zusammen', () => {
    expect(xpiFileName('thunderbird-calendar-addin', '0.1.0')).toBe(
      'thunderbird-calendar-addin-0.1.0.xpi',
    )
  })
})
