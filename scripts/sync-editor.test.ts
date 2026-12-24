import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  checksumOf,
  readModule,
  SOURCE_FILE,
  type SourceInfo,
  syncEditor,
  verifySnapshot,
} from './sync-editor.ts'

const REPO = path.resolve(import.meta.dirname, '..')
const SNAPSHOT = path.join(REPO, 'vendor/linus-editor')
/** Die Quelle liegt nur auf dem Rechner, auf dem auch Linus-Mail ausgecheckt ist */
const SOURCE = path.resolve(REPO, '../thunderbird-mail-addin/src/editor-module')

let work: string
const write = (file: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(work, file)), { recursive: true })
  fs.writeFileSync(path.join(work, file), text)
}

beforeEach(() => {
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'sync-editor-'))
  write(
    'quelle/index.ts',
    "export const EDITOR_MODULE_VERSION = '1.2.3'\nexport * from './editor'\n",
  )
  write('quelle/editor.ts', 'export class Editor {}\n')
  write('quelle/editing/dom.ts', 'export const isText = () => true\n')
  write('quelle/editing/dom.browser.test.ts', 'nur ein Test\n')
  write('quelle/table/table.test.ts', 'nur ein Test\n')
})
afterEach(() => fs.rmSync(work, { recursive: true, force: true }))

describe('Abbild des Editor-Bausteins', () => {
  it('nimmt den Code ohne die Tests', () => {
    expect(readModule(path.join(work, 'quelle')).map(({ file }) => file)).toEqual([
      'editing/dom.ts',
      'editor.ts',
      'index.ts',
    ])
  })

  it('legt das Abbild ab und nennt Quelle, Version und Prüfsumme', () => {
    const info = syncEditor(path.join(work, 'quelle'), path.join(work, 'abbild'))

    expect(fs.readFileSync(path.join(work, 'abbild/editing/dom.ts'), 'utf8')).toBe(
      'export const isText = () => true\n',
    )
    expect(info).toEqual({
      name: 'Linus-Editor-Baustein',
      source: 'https://github.com/lod911/thunderbird-mail-addin',
      path: 'src/editor-module',
      version: '1.2.3',
      files: 3,
      sha256: checksumOf(readModule(path.join(work, 'quelle'))),
    })
    expect(JSON.parse(fs.readFileSync(path.join(work, 'abbild', SOURCE_FILE), 'utf8'))).toEqual(
      info,
    )
    expect(JSON.stringify(info)).not.toContain(work)
  })

  it('räumt weg, was es in der Quelle nicht mehr gibt', () => {
    write('abbild/alt.ts', 'verwaist\n')

    syncEditor(path.join(work, 'quelle'), path.join(work, 'abbild'))

    expect(fs.existsSync(path.join(work, 'abbild/alt.ts'))).toBe(false)
  })

  it('merkt, wenn jemand im Abbild etwas geändert hat', () => {
    syncEditor(path.join(work, 'quelle'), path.join(work, 'abbild'))
    expect(verifySnapshot(path.join(work, 'abbild'))).toEqual([])

    write('abbild/editor.ts', 'export class Editor { changed = true }\n')

    expect(verifySnapshot(path.join(work, 'abbild'))).toEqual([
      'Das Abbild passt nicht zu seiner Prüfsumme: Geändert wird nur in der Quelle.',
    ])
  })

  it('merkt, wenn die Quelle weiter ist als das Abbild', () => {
    syncEditor(path.join(work, 'quelle'), path.join(work, 'abbild'))
    write('quelle/editor.ts', 'export class Editor { newer = true }\n')

    expect(verifySnapshot(path.join(work, 'abbild'), path.join(work, 'quelle'))).toEqual([
      'Die Quelle hat sich geändert: «npm run sync-editor» ausführen.',
    ])
  })
})

describe('Das Abbild im Repository', () => {
  it('ist unverändert', () => {
    expect(verifySnapshot(SNAPSHOT)).toEqual([])
    const info = JSON.parse(fs.readFileSync(path.join(SNAPSHOT, SOURCE_FILE), 'utf8')) as SourceInfo
    expect(info.version).toMatch(/^\d+\.\d+\.\d+$/)
  })

  it.skipIf(!fs.existsSync(SOURCE))('gleicht der Quelle in Linus-Mail', () => {
    expect(verifySnapshot(SNAPSHOT, SOURCE)).toEqual([])
  })
})
