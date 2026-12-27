import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS } from '../core/settings/settings'
import { startView } from '../core/tasks/task-view'
import {
  loadRecentCommands,
  loadSettings,
  loadStartSnapshot,
  loadTaskView,
  rememberCommand,
  saveSettings,
  saveStartSnapshot,
  saveTaskView,
} from './storage'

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
    data.set('taskView', 'kaputt')

    expect(await loadSettings()).toEqual(DEFAULT_SETTINGS)
    expect(await loadTaskView()).toEqual(startView())
  })

  it('merkt sich die Ansicht des Tabs der Aufgaben', async () => {
    const view = { ...startView(), mode: 'simple', search: 'beispiel', sideOpen: false } as const

    expect(await loadTaskView()).toEqual(startView())
    await saveTaskView(view)

    expect(await loadTaskView()).toEqual(view)
  })
})

describe('Zuletzt verwendete Befehle des Befehlsmenüs', () => {
  it('sind am Anfang leer', async () => {
    expect(await loadRecentCommands()).toEqual([])
  })

  it('führen den jüngsten zuerst und jeden nur einmal', async () => {
    await rememberCommand('sync')
    await rememberCommand('sibling-search-search')
    await rememberCommand('sync')

    expect(await loadRecentCommands()).toEqual(['sync', 'sibling-search-search'])
  })

  it('lesen nur, was eine Liste aus Kennungen ist', async () => {
    data.set('recentCommands', ['sync', 7, null])
    expect(await loadRecentCommands()).toEqual(['sync'])

    data.set('recentCommands', 'sync')
    expect(await loadRecentCommands()).toEqual([])
  })
})
