import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { askLinusMail, LINUS_MAIL_ID, runMailAction } from './mail-action'

const api = {
  messages: { get: vi.fn(async (..._args: unknown[]) => ({ headerMessageId: 'a@example.com' })) },
  compose: {
    beginReply: vi.fn(async (..._args: unknown[]) => ({ id: 32 })),
    beginForward: vi.fn(async (..._args: unknown[]) => ({})),
  },
  runtime: { sendMessage: vi.fn(async (..._args: unknown[]): Promise<unknown> => undefined) },
  mailTools: { runCommand: vi.fn(async (..._args: unknown[]) => true) },
}
const withoutLinusMail = () =>
  api.runtime.sendMessage.mockRejectedValue(
    new Error('Could not establish connection. Receiving end does not exist.'),
  )

beforeEach(() => vi.stubGlobal('messenger', api))
afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetAllMocks()
  api.messages.get.mockImplementation(async () => ({ headerMessageId: 'a@example.com' }))
  api.mailTools.runCommand.mockImplementation(async () => true)
})

describe('Frage an Linus-Mail', () => {
  it('geht an das Add-in Linus-Mail und liefert dessen Antwort', async () => {
    api.runtime.sendMessage.mockResolvedValue({ handled: true })

    expect(await askLinusMail({ type: 'ping' })).toEqual({ handled: true })
    expect(api.runtime.sendMessage).toHaveBeenCalledExactlyOnceWith(LINUS_MAIL_ID, {
      type: 'ping',
    })
    expect(LINUS_MAIL_ID).toBe('mail-addin@lod911')
  })

  it('liefert `null`, wenn Linus-Mail fehlt oder die Frage nicht kennt', async () => {
    withoutLinusMail()
    expect(await askLinusMail({ type: 'ping' })).toBeNull()
    api.runtime.sendMessage.mockResolvedValue(undefined)
    expect(await askLinusMail({ type: 'ping' })).toBeNull()
  })
})

describe('Antworten und Weiterleiten aus dem Befehlsmenü', () => {
  it('gehen mit Linus-Mail an dessen Linus-Editor', async () => {
    api.runtime.sendMessage.mockResolvedValue({ handled: true })

    expect(await runMailAction(7, 'replyAll')).toBe(true)

    expect(api.runtime.sendMessage).toHaveBeenCalledExactlyOnceWith(LINUS_MAIL_ID, {
      type: 'respond',
      kind: 'replyAll',
      messageId: 7,
      headerMessageId: 'a@example.com',
    })
    expect(api.compose.beginReply).not.toHaveBeenCalled()
  })

  it('öffnen ohne Linus-Mail Thunderbirds eigenes Fenster', async () => {
    withoutLinusMail()

    expect(await runMailAction(7, 'reply')).toBe(true)
    expect(await runMailAction(7, 'replyAll')).toBe(true)
    expect(await runMailAction(7, 'forward')).toBe(true)

    expect(api.compose.beginReply.mock.calls).toEqual([
      [7, 'replyToSender'],
      [7, 'replyToAll'],
    ])
    expect(api.compose.beginForward).toHaveBeenCalledExactlyOnceWith(7)
  })

  it('öffnen Thunderbirds Fenster auch, wenn ein älteres Linus-Mail die Frage nicht kennt', async () => {
    api.runtime.sendMessage.mockResolvedValue(undefined)

    await runMailAction(7, 'reply')

    expect(api.compose.beginReply).toHaveBeenCalledExactlyOnceWith(7, 'replyToSender')
  })
})

describe('Spam und Löschen aus dem Befehlsmenü', () => {
  it('lösen Thunderbirds eigene Befehle an der gewählten Mail aus', async () => {
    expect(await runMailAction(7, 'junk')).toBe(true)
    expect(await runMailAction(7, 'delete')).toBe(true)

    expect(api.mailTools.runCommand.mock.calls).toEqual([
      ['cmd_markAsJunk', 'a@example.com'],
      ['cmd_deleteMessage', 'a@example.com'],
    ])
    expect(api.runtime.sendMessage).not.toHaveBeenCalled()
  })

  it('melden, wenn die Mail in Thunderbird nicht mehr gewählt ist', async () => {
    api.mailTools.runCommand.mockResolvedValue(false)

    expect(await runMailAction(7, 'delete')).toBe(false)
  })
})
