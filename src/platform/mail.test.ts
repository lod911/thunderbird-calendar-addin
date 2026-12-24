import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { forwardMail, openMail, replyToMail } from './mail'

const api = {
  messages: { query: vi.fn(async (..._args: unknown[]) => ({ messages: [{ id: 7 }] })) },
  compose: {
    beginReply: vi.fn(async (..._args: unknown[]) => ({})),
    beginForward: vi.fn(async (..._args: unknown[]) => ({})),
  },
  messageDisplay: { open: vi.fn(async (..._args: unknown[]) => ({})) },
  calendarData: { hasSender: vi.fn(async () => true) },
}

beforeEach(() => vi.stubGlobal('messenger', api))
afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('«Mail öffnen» (V136, V142)', () => {
  it('öffnet die Mail über ihre Kennung in einem Tab', async () => {
    expect(await openMail('a@example.com')).toEqual({ status: 'done' })

    expect(api.messageDisplay.open).toHaveBeenCalledExactlyOnceWith({
      headerMessageId: 'a@example.com',
      active: true,
    })
  })

  it('meldet «nicht mehr vorhanden», wenn Thunderbird die Mail nirgends findet', async () => {
    api.messageDisplay.open.mockRejectedValueOnce(
      new Error('Unknown or invalid headerMessageId: a@example.com.'),
    )

    expect(await openMail('a@example.com')).toEqual({ status: 'gone' })
  })

  it('nennt den Grund, wenn das Öffnen anders scheitert', async () => {
    api.messageDisplay.open.mockRejectedValueOnce(new Error('Kein Fenster'))

    expect(await openMail('a@example.com')).toEqual({ status: 'failed', reason: 'Kein Fenster' })
  })
})

describe('«Antworten» und «Weiterleiten» (V142)', () => {
  it('sucht die Mail und öffnet die Antwort an den Absender', async () => {
    expect(await replyToMail('a@example.com')).toEqual({ status: 'done' })

    expect(api.messages.query).toHaveBeenCalledExactlyOnceWith({
      headerMessageId: 'a@example.com',
    })
    expect(api.compose.beginReply).toHaveBeenCalledExactlyOnceWith(7, 'replyToSender')
  })

  it('öffnet das Weiterleiten', async () => {
    expect(await forwardMail('a@example.com')).toEqual({ status: 'done' })

    expect(api.compose.beginForward).toHaveBeenCalledExactlyOnceWith(7)
  })

  it('meldet «nicht mehr vorhanden», wenn die Suche nichts findet', async () => {
    api.messages.query.mockResolvedValueOnce({ messages: [] })

    expect(await replyToMail('a@example.com')).toEqual({ status: 'gone' })
    expect(api.compose.beginReply).not.toHaveBeenCalled()
  })

  it('öffnet nichts ohne Mailkonto mit Absenderadresse', async () => {
    api.calendarData.hasSender.mockResolvedValue(false)

    expect(await replyToMail('a@example.com')).toEqual({ status: 'noSender' })
    expect(await forwardMail('a@example.com')).toEqual({ status: 'noSender' })
    expect(api.compose.beginReply).not.toHaveBeenCalled()
    expect(api.compose.beginForward).not.toHaveBeenCalled()
    api.calendarData.hasSender.mockResolvedValue(true)
  })

  it('nennt den Grund, wenn die Suche oder das Fenster scheitert', async () => {
    api.messages.query.mockRejectedValueOnce(new Error('Suche gestört'))
    expect(await replyToMail('a@example.com')).toEqual({
      status: 'failed',
      reason: 'Suche gestört',
    })

    api.compose.beginForward.mockRejectedValueOnce(new Error('Fenster gestört'))
    expect(await forwardMail('a@example.com')).toEqual({
      status: 'failed',
      reason: 'Fenster gestört',
    })
  })
})
