import { describe, expect, it } from 'vitest'
import { type FindRequest, parseFindRequest, replySubject } from './request'

const NOW = new Date(2027, 0, 12, 9, 40).getTime()
const request: FindRequest = {
  startMs: new Date(2027, 0, 14, 13, 0).getTime(),
  durationMinutes: 60,
  reply: { messageId: 'einladung@example.com', sender: 'Rita Beispiel', subject: 'Workshop' },
  at: NOW - 1000,
}

describe('Wunsch «Andere Zeit vorschlagen» aus einer Einladung (V155)', () => {
  it('liest einen frischen Wunsch', () => {
    expect(parseFindRequest(request, NOW)).toEqual(request)
  })

  it('nimmt einen Wunsch ohne Dauer; dann gilt die Standard-Dauer', () => {
    expect(parseFindRequest({ ...request, durationMinutes: null }, NOW)?.durationMinutes).toBeNull()
  })

  it('verwirft einen alten Wunsch aus einer früheren Sitzung', () => {
    expect(parseFindRequest({ ...request, at: NOW - 61_000 }, NOW)).toBeNull()
  })

  it.each([
    ['nichts', null],
    ['Text', 'Workshop'],
    ['ohne Beginn', { ...request, startMs: 'morgen' }],
    ['ohne Bezug', { ...request, reply: null }],
    ['Bezug ohne Kennung', { ...request, reply: { sender: 'Rita', subject: 'Workshop' } }],
    ['Bezug mit Zahl als Betreff', { ...request, reply: { ...request.reply, subject: 7 } }],
  ])('verwirft Unbrauchbares: %s', (_name, value) => {
    expect(parseFindRequest(value, NOW)).toBeNull()
  })
})

describe('Wunsch «Zeit finden» aus einer offenen Mail im Linus-Editor (K8.9)', () => {
  const fromEditor = { ...request, reply: null, editor: { windowId: 12, subject: 'Offerte' } }

  it('liest den Wunsch mit dem Fenster des Editors und dem Betreff der Mail', () => {
    expect(parseFindRequest(fromEditor, NOW)).toEqual(fromEditor)
  })

  it('nimmt eine Mail ohne Betreff', () => {
    const blank = { ...fromEditor, editor: { windowId: 12, subject: '' } }

    expect(parseFindRequest(blank, NOW)?.editor).toEqual({ windowId: 12, subject: '' })
  })

  it.each([
    ['Fenster als Text', { ...fromEditor, editor: { windowId: '12', subject: 'Offerte' } }],
    ['ohne Betreff', { ...fromEditor, editor: { windowId: 12 } }],
    ['kein Objekt', { ...fromEditor, editor: 12 }],
  ])('verwirft Unbrauchbares: %s', (_name, value) => {
    expect(parseFindRequest(value, NOW)).toBeNull()
  })
})

describe('Betreff der Antwort', () => {
  it('stellt «Re: » voran', () => {
    expect(replySubject('Workshop')).toBe('Re: Workshop')
  })

  it('verdoppelt ein vorhandenes «Re:» oder «AW:» nicht', () => {
    expect(replySubject('Re: Workshop')).toBe('Re: Workshop')
    expect(replySubject('AW: Workshop')).toBe('AW: Workshop')
    expect(replySubject('re:Workshop')).toBe('re:Workshop')
  })
})
