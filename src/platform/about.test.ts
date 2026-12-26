import { describe, expect, it, vi } from 'vitest'
import { describeAbout, REPOSITORY } from './about'

const source = (published: () => Promise<unknown>) => ({
  name: 'Linus-Kalender',
  version: '1.6.0',
  licenseNote: 'Freie Software.',
  libraryNote: 'Dazu kommt der Linus-Editor.',
  loadPublished: published,
})

describe('Linus-Kalender beschreibt sich für «Über»', () => {
  it('mit dem, was im Add-in liegt: Change-Log bis zur Version, Pakete, Vermerk und Lizenz', async () => {
    const about = await describeAbout(source(async () => []))
    expect(about).toMatchObject({
      name: 'Linus-Kalender',
      version: '1.6.0',
      repository: REPOSITORY,
      licenseNote: 'Freie Software.',
    })
    expect(about.changelog[0]?.version).toBe('1.6.0')
    expect(about.changelog.at(-1)?.version).toBe('0.1.0')
    expect(about.libraries.bundled.map((library) => library.name)).toContain('preact')
    expect(about.libraries.tools.map((library) => library.name)).toContain('vitest')
    expect(about.libraries.note).toBe('Dazu kommt der Linus-Editor.')
    expect(about.notice).toContain('Li.O.')
    expect(about.license).toContain('GNU GENERAL PUBLIC LICENSE')
    expect(about.newer).toEqual([])
  })

  it('nennt, was neuer veröffentlicht ist, und kommt auch ohne Netz zurecht', async () => {
    const newer = { version: '99.0.0', date: '2027-01-10', changes: ['Etwas Neues'] }
    expect((await describeAbout(source(async () => [newer]))).newer).toEqual([newer])
    const quiet = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const offline = await describeAbout(source(() => Promise.reject(new Error('kein Netz'))))
    quiet.mockRestore()
    expect(offline.newer).toBeNull()
    expect(offline.changelog.length).toBeGreaterThan(0)
  })
})
