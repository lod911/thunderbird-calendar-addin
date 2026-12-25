import { afterEach, describe, expect, it, vi } from 'vitest'
import manifest from '../manifest.json'
import { loadPublishedChangelog, PUBLISHED_RELEASES_URL } from './published-changelog'

afterEach(() => vi.unstubAllGlobals())

describe('Veröffentlichter Change-Log', () => {
  it('liest die Releases des Repositories, aus dem auch die Updates kommen', () => {
    const repo = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/releases\/latest\/download\//.exec(
      manifest.browser_specific_settings.gecko.update_url,
    )?.[1]
    const folder = `https://api.github.com/repos/${repo}/`
    expect(PUBLISHED_RELEASES_URL).toBe(`${folder}releases?per_page=100`)
    const csp = manifest.content_security_policy.extension_pages
    expect(csp.startsWith("script-src 'self'")).toBe(true)
    expect(csp.endsWith(` ${folder}`)).toBe(true)
  })

  it('verrät beim Abrufen nichts über den User und meldet Fehler', async () => {
    const release = { tag_name: 'v2.3.0', published_at: '2027-01-15T08:00:00Z', body: '- Neu' }
    const fetchMock = vi.fn(async () => Response.json([release]))
    vi.stubGlobal('fetch', fetchMock)
    expect(await loadPublishedChangelog()).toEqual([
      { version: '2.3.0', date: '2027-01-15', changes: ['Neu'] },
    ])
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      PUBLISHED_RELEASES_URL,
      expect.objectContaining({ credentials: 'omit', referrerPolicy: 'no-referrer' }),
    )

    fetchMock.mockResolvedValueOnce(new Response('', { status: 404 }))
    await expect(loadPublishedChangelog()).rejects.toThrow('404')
  })
})
