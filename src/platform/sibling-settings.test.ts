import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { changeSiblingSetting, loadSiblingAbout, loadSiblingSettings } from './sibling-settings'

const VIEWER = 'mail-viewer-addin@lod911'
const check = { key: 'fitWidth', kind: 'check', label: 'An die Breite anpassen', value: false }
const answer = (value: boolean) => ({
  name: 'Linus-Mail-Viewer',
  changed: true,
  sections: [{ id: 'view', title: 'Ansicht', fields: [{ ...check, value }] }],
})

const sendMessage = vi.fn(async (..._args: unknown[]): Promise<unknown> => undefined)

beforeEach(() => vi.stubGlobal('messenger', { runtime: { sendMessage } }))
afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

describe('Einstellungs-Gespräch: Linus-Kalender fragt ein Geschwister-Add-in', () => {
  it('fragt das Add-in mit dieser Kennung und liefert dessen Beschreibung, geprüft', async () => {
    sendMessage.mockResolvedValue(answer(false))

    expect(await loadSiblingSettings(VIEWER)).toEqual({
      addonId: VIEWER,
      name: 'Linus-Mail-Viewer',
      sections: [{ id: 'view', title: 'Ansicht', fields: [check] }],
    })
    expect(sendMessage).toHaveBeenCalledExactlyOnceWith(VIEWER, { type: 'settings' })
  })

  it('schickt eine Änderung an dasselbe Add-in und liefert den Stand danach', async () => {
    sendMessage.mockResolvedValue(answer(true))

    const after = await changeSiblingSetting(VIEWER, 'fitWidth', true)

    expect(sendMessage).toHaveBeenCalledExactlyOnceWith(VIEWER, {
      type: 'setSetting',
      key: 'fitWidth',
      value: true,
    })
    expect(after?.sections[0]?.fields[0]?.value).toBe(true)
  })

  it('liefert `null`, wenn das Add-in fehlt, schweigt oder Unbrauchbares sagt', async () => {
    sendMessage.mockRejectedValue(
      new Error('Could not establish connection. Receiving end does not exist.'),
    )
    expect(await loadSiblingSettings(VIEWER)).toBeNull()
    expect(await changeSiblingSetting(VIEWER, 'fitWidth', true)).toBeNull()

    sendMessage.mockResolvedValue(undefined)
    expect(await loadSiblingSettings(VIEWER)).toBeNull()

    sendMessage.mockResolvedValue({ version: '0.2.0' })
    expect(await loadSiblingSettings(VIEWER)).toBeNull()
  })

  it('fragt für «Über» dasselbe Add-in nach seiner Beschreibung', async () => {
    sendMessage.mockResolvedValue({ name: 'Linus-Mail-Viewer', version: '0.4.0', changelog: [] })

    const about = await loadSiblingAbout(VIEWER)
    expect(about).toMatchObject({ name: 'Linus-Mail-Viewer', version: '0.4.0', changelog: [] })
    // Der Viewer sieht nicht selbst nach Neuerem: Die Angabe fehlt
    expect(about && 'newer' in about).toBe(false)
    expect(sendMessage).toHaveBeenCalledExactlyOnceWith(VIEWER, { type: 'about' })

    sendMessage.mockResolvedValue(undefined)
    expect(await loadSiblingAbout(VIEWER)).toBeNull()
  })

  it('fragt keine fremde Kennung', async () => {
    sendMessage.mockResolvedValue(answer(false))

    expect(await loadSiblingAbout('fremd@example.com')).toBeNull()
    expect(await loadSiblingSettings('fremd@example.com')).toBeNull()
    expect(await changeSiblingSetting('fremd@example.com', 'fitWidth', true)).toBeNull()
    expect(sendMessage).not.toHaveBeenCalled()
  })
})
