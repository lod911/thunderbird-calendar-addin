import { describe, expect, it } from 'vitest'
import { calendar } from '../../tests/support/items'
import { t } from '../../tests/support/texts'
import type { SettingsAnswer } from '../core/settings/conversation'
import { DEFAULT_SETTINGS, type Settings } from '../core/settings/settings'
import type { TakeoverState } from '../core/takeover/state'
import { createSettingsBridge, type SettingsBridgeApi } from './settings-bridge'

const MAIL = 'mail-addin@lod911'
const VIEWER = 'mail-viewer-addin@lod911'
const SEARCH = 'search-addin@lod911'

/** Ein Speicher wie `storage.local`: Lesen und Schreiben brauchen je einen Atemzug */
function fakeApi(stored: Partial<Settings> = {}) {
  const state = {
    settings: { ...DEFAULT_SETTINGS, ...stored } as Settings,
    saved: [] as Settings[],
    loads: 0,
    takeover: null as TakeoverState | null,
    saveError: null as Error | null,
  }
  const api: SettingsBridgeApi = {
    name: () => 'Linus-Kalender',
    loadSettings: async () => {
      state.loads += 1
      return state.settings
    },
    saveSettings: async (next) => {
      await Promise.resolve()
      if (state.saveError) throw state.saveError
      state.settings = next
      state.saved.push(next)
    },
    context: async () => ({
      t,
      nowMs: new Date(2027, 0, 12, 9, 40).getTime(),
      calendars: [calendar(), calendar({ id: 'team', name: 'Team', type: 'caldav' })],
      takeover: state.takeover,
    }),
  }
  return { state, answer: createSettingsBridge(api) }
}

const shownValue = (answer: SettingsAnswer | undefined, key: string) =>
  answer?.sections.flatMap((section) => section.fields).find((field) => field.key === key)?.value

describe('Einstellungs-Gespräch: Linus-Kalender antwortet', () => {
  it('beschreibt auf «settings» seine Einstellungen und nennt seinen Namen', async () => {
    const { answer } = fakeApi({ toastSeconds: 10 })

    const said = await answer({ type: 'settings' }, VIEWER)

    expect(said?.name).toBe('Linus-Kalender')
    expect(said?.sections.map(({ id }) => id)).toEqual([
      'general',
      'views',
      'newItems',
      'findTime',
      'mail',
    ])
    expect(shownValue(said, 'toastSeconds')).toBe('10')
    expect(said).not.toHaveProperty('changed')
  })

  it('antwortet jedem der drei anderen Linus-Add-ins', async () => {
    const { answer } = fakeApi()

    for (const sibling of [MAIL, VIEWER, SEARCH]) {
      expect(shownValue(await answer({ type: 'settings' }, sibling), 'startArea')).toBe('plan')
    }
  })

  it('antwortet keinem anderen Absender und liest für ihn auch nichts', () => {
    const { answer, state } = fakeApi()

    expect(answer({ type: 'settings' }, 'fremd@example.com')).toBeUndefined()
    expect(answer({ type: 'settings' }, 'calendar-addin@lod911')).toBeUndefined()
    expect(answer({ type: 'settings' }, undefined)).toBeUndefined()
    expect(
      answer({ type: 'setSetting', key: 'completedShown', value: true }, 'fremd@example.com'),
    ).toBeUndefined()
    expect(state.loads).toBe(0)
    expect(state.saved).toEqual([])
  })

  it('schweigt auf Fragen, die nicht zum Einstellungs-Gespräch gehören', () => {
    const { answer, state } = fakeApi()

    expect(answer({ type: 'ping' }, MAIL)).toBeUndefined()
    expect(answer({ type: 'findTime', editorWindowId: 12 }, MAIL)).toBeUndefined()
    expect(answer({ key: 'completedShown', value: true }, VIEWER)).toBeUndefined()
    expect(answer(null, VIEWER)).toBeUndefined()
    expect(answer('settings', VIEWER)).toBeUndefined()
    expect(state.loads).toBe(0)
  })

  it('speichert auf «setSetting» den Wert und beschreibt den Stand danach', async () => {
    const { answer, state } = fakeApi()

    const said = await answer({ type: 'setSetting', key: 'toastSeconds', value: '15' }, VIEWER)

    expect(state.saved).toEqual([{ ...DEFAULT_SETTINGS, toastSeconds: 15 }])
    expect(said?.changed).toBe(true)
    expect(said?.name).toBe('Linus-Kalender')
    expect(shownValue(said, 'toastSeconds')).toBe('15')
  })

  it('setzt Haken, Farbe und den Auszug eines Kalenders', async () => {
    const { answer, state } = fakeApi()

    await answer({ type: 'setSetting', key: 'completedShown', value: true }, MAIL)
    await answer({ type: 'setSetting', key: 'todayColor', value: '#FFE08A' }, MAIL)
    const said = await answer({ type: 'setSetting', key: 'excerpt:team', value: 'link' }, MAIL)

    expect(state.settings).toEqual({
      ...DEFAULT_SETTINGS,
      completedShown: true,
      todayColor: '#ffe08a',
      excerptLevels: { team: 'link' },
    })
    expect(shownValue(said, 'todayColor')).toBe('#ffe08a')
    expect(shownValue(said, 'excerpt:team')).toBe('link')
  })

  it('speichert nichts bei ungültigem Wert oder unbekanntem Schlüssel und sagt, was gilt', async () => {
    const { answer, state } = fakeApi({ toastSeconds: 7 })

    const wrongValue = await answer({ type: 'setSetting', key: 'toastSeconds', value: '4' }, VIEWER)
    const wrongKey = await answer({ type: 'setSetting', key: 'lastView', value: 'month' }, VIEWER)
    const noKey = await answer({ type: 'setSetting' }, VIEWER)

    expect(state.saved).toEqual([])
    expect([wrongValue?.changed, wrongKey?.changed, noKey?.changed]).toEqual([false, false, false])
    expect(shownValue(wrongValue, 'toastSeconds')).toBe('7')
    expect(wrongKey?.sections).toEqual(wrongValue?.sections)
  })

  it('lässt den gesperrten Schalter der Übernahme, wie er ist', async () => {
    const { answer, state } = fakeApi()
    state.takeover = { isTakenOver: false, missing: ['tabmail.openTab'], total: 15 }

    const said = await answer({ type: 'setSetting', key: 'showOld', value: false }, VIEWER)

    expect(said?.changed).toBe(false)
    expect(state.saved).toEqual([])
    expect(
      said?.sections.flatMap(({ fields }) => fields).find(({ key }) => key === 'showOld'),
    ).toMatchObject({ value: true, disabled: true })
  })

  it('zwei Änderungen zur selben Zeit gehen beide ein, der Reihe nach', async () => {
    const { answer, state } = fakeApi()

    const [first, second] = await Promise.all([
      answer({ type: 'setSetting', key: 'toastSeconds', value: '30' }, MAIL),
      answer({ type: 'setSetting', key: 'completedShown', value: true }, VIEWER),
    ])

    expect(state.settings).toEqual({ ...DEFAULT_SETTINGS, toastSeconds: 30, completedShown: true })
    expect(shownValue(first, 'completedShown')).toBe(false)
    expect(shownValue(second, 'toastSeconds')).toBe('30')
  })

  it('meldet einen Fehler beim Speichern dem Fragenden und antwortet danach wieder', async () => {
    const { answer, state } = fakeApi()
    state.saveError = new Error('Speicher voll')

    await expect(
      answer({ type: 'setSetting', key: 'toastSeconds', value: '30' }, VIEWER),
    ).rejects.toThrow('Speicher voll')

    state.saveError = null
    const said = await answer({ type: 'settings' }, VIEWER)
    expect(shownValue(said, 'toastSeconds')).toBe('5')
  })
})
