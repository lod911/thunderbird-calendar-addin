import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getAddonVersion, openLink } from './runtime'

let opened: string[]

beforeEach(() => {
  opened = []
  vi.stubGlobal('messenger', {
    runtime: { getManifest: () => ({ version: '1.2.3' }) },
    windows: { openDefaultBrowser: async (url: string) => void opened.push(url) },
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('Laufzeit', () => {
  it('nennt die installierte Version', () => {
    expect(getAddonVersion()).toBe('1.2.3')
  })

  it('öffnet eine Webadresse im Browser des Systems', async () => {
    await openLink('https://example.org/seite')
    expect(opened).toEqual(['https://example.org/seite'])
  })

  it('öffnet nichts anderes als https', async () => {
    await openLink('javascript:alert(1)')
    await openLink('file:///etc/passwd')
    await openLink('http://example.org/')
    await openLink('kein Link')
    expect(opened).toEqual([])
  })
})
