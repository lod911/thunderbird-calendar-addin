import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { copyToShare, shareTarget } from './copy-to-share'

let sandbox: string
let dist: string
let share: string
let target: string

beforeEach(() => {
  sandbox = mkdtempSync(join(tmpdir(), 'copy-to-share-'))
  dist = join(sandbox, 'dist')
  share = join(sandbox, 'share')
  target = join(share, 'thunderbird-calendar-addin-dev')
  mkdirSync(join(dist, '_locales/de'), { recursive: true })
  writeFileSync(join(dist, 'manifest.json'), '{}')
  writeFileSync(join(dist, '_locales/de/messages.json'), '{}')
  mkdirSync(share)
  writeFileSync(join(share, 'fremde-datei.txt'), 'nicht anfassen')
})

afterEach(() => {
  rmSync(sandbox, { recursive: true, force: true })
})

describe('copyToShare', () => {
  it('zielt fest auf den Unterordner der Freigabe aus SHARE_DIR', () => {
    expect(shareTarget('/mnt/freigabe')).toBe('/mnt/freigabe/thunderbird-calendar-addin-dev')
    expect(() => shareTarget(undefined)).toThrow('SHARE_DIR fehlt')
  })

  it('kopiert den Build samt Unterordnern in den Zielordner', async () => {
    await copyToShare(dist, target)

    expect(existsSync(join(target, 'manifest.json'))).toBe(true)
    expect(existsSync(join(target, '_locales/de/messages.json'))).toBe(true)
  })

  it('ersetzt den bisherigen Inhalt des Zielordners', async () => {
    mkdirSync(join(target, 'alt'), { recursive: true })
    writeFileSync(join(target, 'alt/veraltet.js'), '')

    await copyToShare(dist, target)

    expect(readdirSync(target).sort()).toEqual(['_locales', 'manifest.json'])
  })

  it('lässt Dateien neben dem Zielordner unverändert', async () => {
    await copyToShare(dist, target)

    expect(readdirSync(share).sort()).toEqual([
      'fremde-datei.txt',
      'thunderbird-calendar-addin-dev',
    ])
  })

  it('verweigert einen Zielordner mit anderem Namen und löscht nichts', async () => {
    await expect(copyToShare(dist, share)).rejects.toThrow(/thunderbird-calendar-addin-dev/)

    expect(existsSync(join(share, 'fremde-datei.txt'))).toBe(true)
  })

  it('verweigert einen Build ohne manifest.json und lässt das Ziel unverändert', async () => {
    mkdirSync(target)
    writeFileSync(join(target, 'manifest.json'), 'bisher')
    rmSync(join(dist, 'manifest.json'))

    await expect(copyToShare(dist, target)).rejects.toThrow(/npm run build/)

    expect(readdirSync(target)).toEqual(['manifest.json'])
  })

  it('meldet eine nicht eingebundene Freigabe verständlich', async () => {
    const missing = join(sandbox, 'nicht-eingebunden', 'thunderbird-calendar-addin-dev')

    await expect(copyToShare(dist, missing)).rejects.toThrow(/Freigabe nicht erreichbar/)
  })
})
