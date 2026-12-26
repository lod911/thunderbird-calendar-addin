import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadSiblingCommands, runSiblingCommand } from './sibling-commands'

const MAIL = 'mail-addin@lod911'
const VIEWER = 'mail-viewer-addin@lod911'
const SEARCH = 'search-addin@lod911'

const sendMessage = vi.fn(async (..._args: unknown[]): Promise<unknown> => undefined)

beforeEach(() => vi.stubGlobal('messenger', { runtime: { sendMessage } }))
afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

describe('Befehls-Gespräch: Linus-Kalender fragt die Geschwister-Add-ins (K12.14)', () => {
  it('fragt jedes der anderen Linus-Add-ins einzeln nach seinen Befehlen', async () => {
    await loadSiblingCommands()

    expect(sendMessage.mock.calls).toEqual([
      [MAIL, { type: 'commands' }],
      [VIEWER, { type: 'commands' }],
      [SEARCH, { type: 'commands' }],
    ])
  })

  it('liefert, was geantwortet wurde, geprüft und in fester Reihenfolge; wer fehlt, fehlt still', async () => {
    sendMessage.mockImplementation(async (addonId) => {
      if (addonId === SEARCH) {
        return { name: 'Linus-Suche', commands: [{ id: 'search', title: 'Suche …' }, { id: 7 }] }
      }
      if (addonId === MAIL) return { commands: [{ id: 'new-mail', title: 'Neue Mail' }] }
      // Nicht installiert: Thunderbird meldet einen Fehler
      throw new Error('Could not establish connection. Receiving end does not exist.')
    })

    expect(await loadSiblingCommands()).toEqual([
      {
        addonId: MAIL,
        name: 'Linus-Editor',
        commands: [{ id: 'new-mail', title: 'Neue Mail' }],
      },
      { addonId: SEARCH, name: 'Linus-Suche', commands: [{ id: 'search', title: 'Suche …' }] },
    ])
  })

  it('lässt den Befehl beim Add-in ausführen, dem er gehört', async () => {
    sendMessage.mockResolvedValue({ ok: true })

    expect(await runSiblingCommand(SEARCH, 'search')).toBe(true)
    expect(sendMessage).toHaveBeenCalledExactlyOnceWith(SEARCH, {
      type: 'runCommand',
      id: 'search',
    })
  })

  it('meldet «nicht ausgeführt», wenn das Add-in ablehnt, schweigt oder fehlt', async () => {
    sendMessage.mockResolvedValueOnce({ ok: false })
    expect(await runSiblingCommand(SEARCH, 'search')).toBe(false)

    expect(await runSiblingCommand(SEARCH, 'search')).toBe(false)

    sendMessage.mockRejectedValueOnce(new Error('Receiving end does not exist.'))
    expect(await runSiblingCommand(SEARCH, 'search')).toBe(false)
  })

  it('schickt nichts an ein Add-in, das kein Linus-Add-in ist', async () => {
    expect(await runSiblingCommand('fremd@example.com', 'search')).toBe(false)
    expect(sendMessage).not.toHaveBeenCalled()
  })
})
