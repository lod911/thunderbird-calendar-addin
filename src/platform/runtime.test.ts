import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { closeTab, getAddonVersion, openLink } from './runtime'

let opened: string[]
let removed: number[]
let currentTab: { id?: number } | undefined

beforeEach(() => {
  opened = []
  removed = []
  currentTab = { id: 7 }
  vi.stubGlobal('messenger', {
    runtime: { getManifest: () => ({ version: '1.2.3' }) },
    tabs: {
      getCurrent: async () => currentTab,
      remove: async (id: number) => void removed.push(id),
    },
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

  it('schliesst den Tab, in dem die Seite steht', async () => {
    await closeTab()
    expect(removed).toEqual([7])
  })

  it('schliesst nichts, wenn die Seite in keinem Tab steht', async () => {
    currentTab = undefined
    await closeTab()
    expect(removed).toEqual([])
  })
})
