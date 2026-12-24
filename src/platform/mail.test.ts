import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { composeTable, forwardMail, openMail, replyToMail, replyWithTable } from './mail'

const HTML_BODY = '<html><body><p><br></p><blockquote type="cite">Hallo</blockquote></body></html>'
const api = {
  messages: { query: vi.fn(async (..._args: unknown[]) => ({ messages: [{ id: 7 }] })) },
  compose: {
    beginNew: vi.fn(async (..._args: unknown[]) => ({ id: 31 })),
    beginReply: vi.fn(async (..._args: unknown[]) => ({ id: 32 })),
    beginForward: vi.fn(async (..._args: unknown[]) => ({})),
    getComposeDetails: vi.fn(async (..._args: unknown[]) => ({
      isPlainText: false,
      body: HTML_BODY,
      plainTextBody: '',
    })),
    setComposeDetails: vi.fn(async (..._args: unknown[]) => undefined),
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

describe('Tabelle aus «Zeit finden» in eine Mail (V154, V155)', () => {
  const table = { html: '<p>Satz</p><table></table>', text: 'Satz\n\nZeile' }

  it('öffnet eine neue Mail ohne Empfänger und Betreff und setzt die Tabelle an den Anfang', async () => {
    expect(await composeTable(table)).toEqual({ status: 'done' })

    expect(api.compose.beginNew).toHaveBeenCalledExactlyOnceWith()
    expect(api.compose.getComposeDetails).toHaveBeenCalledExactlyOnceWith(31)
    expect(api.compose.setComposeDetails).toHaveBeenCalledExactlyOnceWith(31, {
      body: '<html><body><p>Satz</p><table></table><p><br></p><blockquote type="cite">Hallo</blockquote></body></html>',
    })
  })

  it('schreibt Zeilen, wenn der User Mails als reinen Text verfasst', async () => {
    api.compose.getComposeDetails.mockResolvedValueOnce({
      isPlainText: true,
      body: '',
      plainTextBody: '\n-- \nBen',
    })

    await composeTable(table)

    expect(api.compose.setComposeDetails).toHaveBeenCalledExactlyOnceWith(31, {
      plainTextBody: 'Satz\n\nZeile\n\n-- \nBen',
    })
  })

  it('öffnet die Antwort an den Absender und setzt die Tabelle über das Zitat', async () => {
    expect(await replyWithTable('a@example.com', table)).toEqual({ status: 'done' })

    expect(api.messages.query).toHaveBeenCalledExactlyOnceWith({
      headerMessageId: 'a@example.com',
    })
    expect(api.compose.beginReply).toHaveBeenCalledExactlyOnceWith(7, 'replyToSender')
    expect(api.compose.setComposeDetails).toHaveBeenCalledExactlyOnceWith(32, {
      body: '<html><body><p>Satz</p><table></table><p><br></p><blockquote type="cite">Hallo</blockquote></body></html>',
    })
  })

  it('schreibt nur die Tabelle, wenn sich der Anfang des Textes nicht finden lässt', async () => {
    api.compose.getComposeDetails.mockResolvedValueOnce({
      isPlainText: false,
      body: 'ohne Rumpf',
      plainTextBody: '',
    })

    expect(await replyWithTable('a@example.com', table)).toEqual({ status: 'done' })

    expect(api.compose.setComposeDetails).toHaveBeenCalledExactlyOnceWith(32, {
      body: table.html,
      plainTextBody: table.text,
    })
  })

  it('öffnet nichts ohne Mailkonto mit Absenderadresse', async () => {
    api.calendarData.hasSender.mockResolvedValue(false)

    expect(await composeTable(table)).toEqual({ status: 'noSender' })
    expect(await replyWithTable('a@example.com', table)).toEqual({ status: 'noSender' })
    expect(api.compose.beginNew).not.toHaveBeenCalled()
    expect(api.compose.beginReply).not.toHaveBeenCalled()
    api.calendarData.hasSender.mockResolvedValue(true)
  })

  it('meldet «nicht mehr vorhanden», wenn die Mail der Einladung fehlt', async () => {
    api.messages.query.mockResolvedValueOnce({ messages: [] })

    expect(await replyWithTable('a@example.com', table)).toEqual({ status: 'gone' })
  })

  it('nennt den Grund, wenn das Fenster scheitert', async () => {
    api.compose.beginNew.mockRejectedValueOnce(new Error('Fenster gestört'))

    expect(await composeTable(table)).toEqual({ status: 'failed', reason: 'Fenster gestört' })
  })
})
