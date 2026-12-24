import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS } from '../core/settings/settings'
import { loadSettings, loadStartSnapshot, saveSettings, saveStartSnapshot } from './storage'

let data: Map<string, unknown>

beforeEach(() => {
  data = new Map()
  vi.stubGlobal('messenger', {
    storage: {
      local: {
        get: async (key: string) => (data.has(key) ? { [key]: data.get(key) } : {}),
        set: async (values: Record<string, unknown>) => {
          for (const [key, value] of Object.entries(values)) data.set(key, value)
        },
      },
    },
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('Speicher', () => {
  it('liefert den Standard, solange nichts gespeichert ist', async () => {
    expect(await loadSettings()).toEqual(DEFAULT_SETTINGS)
  })

  it('merkt sich Startbereich und Startansicht', async () => {
    const settings = { ...DEFAULT_SETTINGS, startArea: 'today', startView: 'month' } as const
    await saveSettings(settings)

    expect(await loadSettings()).toEqual(settings)
  })

  it('legt den Stand für den nächsten Start ab und liefert ihn wieder', async () => {
    const snapshot = { calendars: [], tasks: [], cache: { weeks: [] } }

    expect(await loadStartSnapshot()).toBeNull()
    await saveStartSnapshot(snapshot)

    expect(await loadStartSnapshot()).toEqual(snapshot)
  })

  it('übersteht unlesbare gespeicherte Werte', async () => {
    data.set('settings', { startArea: 42 })

    expect(await loadSettings()).toEqual(DEFAULT_SETTINGS)
  })
})
