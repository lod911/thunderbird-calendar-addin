import { describe, expect, it, vi } from 'vitest'
import { LINUS_MAIL_ID } from '../platform/mail-action'
import { answerLinusMail, type MailBridgeApi } from './mail-bridge'

function fakeApi() {
  const wishes: unknown[] = []
  const api: MailBridgeApi = {
    version: () => '1.1.0',
    requestFind: vi.fn(async (wish) => {
      wishes.push(wish)
    }),
    now: () => 1_800_000_000_000,
  }
  return { api, wishes }
}

describe('Gespräch mit Linus-Mail (K8.9)', () => {
  it('nennt auf «ping» die eigene Version', async () => {
    const { api } = fakeApi()

    expect(await answerLinusMail(api, { type: 'ping' }, LINUS_MAIL_ID)).toEqual({
      version: '1.1.0',
    })
  })

  it('öffnet «Zeit finden» für die Mail, die im Editor offen ist', async () => {
    const { api, wishes } = fakeApi()

    expect(
      await answerLinusMail(
        api,
        { type: 'findTime', editorWindowId: 12, subject: 'Offerte Dach' },
        LINUS_MAIL_ID,
      ),
    ).toEqual({ handled: true })

    expect(wishes).toEqual([
      {
        startMs: 1_800_000_000_000,
        durationMinutes: null,
        reply: null,
        editor: { windowId: 12, subject: 'Offerte Dach' },
      },
    ])
  })

  it('nimmt eine Mail ohne Betreff an', async () => {
    const { api, wishes } = fakeApi()

    await answerLinusMail(api, { type: 'findTime', editorWindowId: 3 }, LINUS_MAIL_ID)

    expect(wishes).toMatchObject([{ editor: { windowId: 3, subject: '' } }])
  })

  it('lehnt «Zeit finden» ohne Fenster ab', async () => {
    const { api, wishes } = fakeApi()

    expect(
      await answerLinusMail(api, { type: 'findTime', editorWindowId: 'x' }, LINUS_MAIL_ID),
    ).toEqual({ handled: false })
    expect(wishes).toEqual([])
  })

  it('meldet, wenn der Kalender-Tab sich nicht öffnen liess', async () => {
    const { api } = fakeApi()
    vi.mocked(api.requestFind).mockRejectedValueOnce(new Error('kein Fenster'))

    expect(
      await answerLinusMail(api, { type: 'findTime', editorWindowId: 12 }, LINUS_MAIL_ID),
    ).toEqual({ handled: false })
  })

  it('antwortet keinem anderen Add-in und schweigt auf unbekannte Fragen', () => {
    const { api, wishes } = fakeApi()

    expect(answerLinusMail(api, { type: 'ping' }, 'fremd@example.com')).toBeUndefined()
    expect(
      answerLinusMail(api, { type: 'findTime', editorWindowId: 12 }, undefined),
    ).toBeUndefined()
    expect(answerLinusMail(api, { type: 'unbekannt' }, LINUS_MAIL_ID)).toBeUndefined()
    expect(answerLinusMail(api, null, LINUS_MAIL_ID)).toBeUndefined()
    expect(wishes).toEqual([])
  })
})
