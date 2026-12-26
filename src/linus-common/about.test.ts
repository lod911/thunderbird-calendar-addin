import { describe, expect, it, vi } from 'vitest'
import {
  answerAbout,
  buildAbout,
  LINUS_COPYRIGHT,
  parseSiblingAbout,
  publishedWithin,
} from './about'
import { LINUS_MAIL_ID, LINUS_VIEWER_ID } from './addons'

const CHANGELOG = [
  { version: '1.2.0', date: '2026-12-20', changes: ['Zweites'] },
  { version: '1.10.0', date: '2026-12-26', changes: ['Noch nicht installiert'] },
  { version: '1.0.0', date: '2026-12-01', changes: ['Erstes'] },
]

const PARTS = {
  name: 'Linus-Mail-Viewer',
  version: '1.2.0',
  repository: 'https://github.com/lod911/thunderbird-mail-viewer-addin',
  licenseNote: 'Freie Software unter der GPL.',
  notice: 'NOTICE-Text',
  license: 'LICENSE-Text',
  installed: CHANGELOG,
  published: null,
  libraries: {
    bundled: [
      {
        name: 'preact',
        version: '11.3.0',
        license: 'MIT',
        npmUrl: 'https://www.npmjs.com/package/preact',
        sourceUrl: 'https://github.com/preactjs/preact',
      },
    ],
    tools: [],
  },
}

describe('Ein Add-in beschreibt sich für «Über»', () => {
  it('nennt Name, Version, Vermerk und die Neuerungen bis zur installierten Version, neueste zuerst', () => {
    const about = buildAbout(PARTS)
    expect(about).toMatchObject({
      name: 'Linus-Mail-Viewer',
      version: '1.2.0',
      copyright: LINUS_COPYRIGHT,
      repository: PARTS.repository,
      notice: 'NOTICE-Text',
      license: 'LICENSE-Text',
    })
    expect(about.changelog.map((entry) => entry.version)).toEqual(['1.2.0', '1.0.0'])
    expect(about.libraries.bundled[0]?.name).toBe('preact')
  })

  it('weiss ohne veröffentlichte Liste nicht, ob es Neueres gibt', () => {
    expect(buildAbout(PARTS).newer).toBeNull()
    expect(buildAbout({ ...PARTS, published: 'kaputt' }).newer).toBeNull()
  })

  it('sagt nichts zu Neuerem, wenn das Add-in gar nicht nachsieht', () => {
    const { published: _, ...quiet } = PARTS
    const about = buildAbout(quiet)
    expect('newer' in about).toBe(false)
    const read = parseSiblingAbout('search-addin@lod911', JSON.parse(JSON.stringify(about)))
    expect(read && 'newer' in read).toBe(false)
  })

  it('nennt aus der veröffentlichten Liste nur, was neuer ist als installiert', () => {
    const about = buildAbout({ ...PARTS, published: CHANGELOG })
    expect(about.newer?.map((entry) => entry.version)).toEqual(['1.10.0'])
    expect(buildAbout({ ...PARTS, version: '1.10.0', published: CHANGELOG }).newer).toEqual([])
  })

  it('gibt einen Satz zu den Bibliotheken mit, wenn es einen gibt', () => {
    expect(buildAbout(PARTS).libraries.note).toBeUndefined()
    expect(buildAbout({ ...PARTS, libraryNote: 'Dazu der Editor.' }).libraries.note).toBe(
      'Dazu der Editor.',
    )
  })
})

describe('Die Antwort eines anderen Add-ins auf «about» wird geprüft', () => {
  const answer = () => JSON.parse(JSON.stringify(buildAbout({ ...PARTS, published: CHANGELOG })))

  it('nimmt eine vollständige Antwort an', () => {
    expect(parseSiblingAbout(LINUS_VIEWER_ID, answer())).toEqual(
      buildAbout({ ...PARTS, published: CHANGELOG }),
    )
  })

  it('antwortet einem fremden Absender nicht und nimmt nichts Unvollständiges', () => {
    expect(parseSiblingAbout('fremd@example', answer())).toBeNull()
    expect(parseSiblingAbout(LINUS_MAIL_ID, null)).toBeNull()
    expect(parseSiblingAbout(LINUS_MAIL_ID, { ...answer(), version: '' })).toBeNull()
    expect(parseSiblingAbout(LINUS_MAIL_ID, { ...answer(), changelog: 'x' })).toBeNull()
  })

  it('lässt nur Links ins Netz mit https zu', () => {
    const risky = answer()
    risky.repository = 'javascript:alert(1)'
    risky.libraries.bundled[0].sourceUrl = 'file:///etc/passwd'
    risky.libraries.bundled.push({ name: 'x', version: '1', license: 'MIT', npmUrl: 'http://x' })
    const about = parseSiblingAbout(LINUS_MAIL_ID, risky)
    expect(about?.repository).toBe('')
    expect(about?.libraries.bundled).toEqual([{ ...PARTS.libraries.bundled[0], sourceUrl: null }])
  })

  it('lässt weg, was es nicht kennt, und Einträge des Change-Logs ohne Form', () => {
    const odd = { ...answer(), extra: 1, newer: 'x' }
    odd.changelog.push({ version: 'eins', date: '2026', changes: [] })
    const about = parseSiblingAbout(LINUS_MAIL_ID, odd)
    expect(about).not.toHaveProperty('extra')
    expect(about?.newer).toBeNull()
    expect(about?.changelog.map((entry) => entry.version)).toEqual(['1.2.0', '1.0.0'])
  })
})

describe('Ein Add-in antwortet auf «about»', () => {
  const describeSelf = vi.fn(async () => buildAbout(PARTS))

  it('einem anderen Linus-Add-in mit seiner Beschreibung', async () => {
    const said = answerAbout(LINUS_VIEWER_ID, describeSelf, { type: 'about' }, LINUS_MAIL_ID)
    expect(await said).toEqual(buildAbout(PARTS))
  })

  it('keinem Fremden, nicht sich selbst und auf keine andere Frage', () => {
    describeSelf.mockClear()
    const ask = (message: unknown, sender: string | undefined) =>
      answerAbout(LINUS_VIEWER_ID, describeSelf, message, sender)
    expect(ask({ type: 'about' }, 'fremd@example')).toBeUndefined()
    expect(ask({ type: 'about' }, undefined)).toBeUndefined()
    expect(ask({ type: 'about' }, LINUS_VIEWER_ID)).toBeUndefined()
    expect(ask({ type: 'settings' }, LINUS_MAIL_ID)).toBeUndefined()
    expect(ask(null, LINUS_MAIL_ID)).toBeUndefined()
    expect(describeSelf).not.toHaveBeenCalled()
  })
})

describe('Die veröffentlichte Liste hält «Über» nicht auf', () => {
  it('gibt weiter, was rechtzeitig kommt', async () => {
    expect(await publishedWithin(async () => CHANGELOG, 50)).toBe(CHANGELOG)
  })

  it('gibt nichts, wenn der Abruf scheitert oder zu lange dauert', async () => {
    const quiet = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(await publishedWithin(() => Promise.reject(new Error('offline')), 50)).toBeNull()
    expect(await publishedWithin(() => new Promise(() => {}), 10)).toBeNull()
    quiet.mockRestore()
  })
})
