import { describe, expect, it } from 'vitest'
import { parseCardRequest } from './messages'

describe('Wünsche der Einladungskarte an das Hintergrundskript', () => {
  it('nimmt die fünf Wünsche an', () => {
    const requests = [
      { type: 'card' },
      { type: 'cardAnswer', messageId: 7, answer: 'tentative', calendarId: 'k1' },
      { type: 'cardSave', messageId: 7, calendarId: 'k1' },
      { type: 'cardApply', messageId: 7 },
      { type: 'cardFindTime', messageId: 7 },
    ]

    expect(requests.map(parseCardRequest)).toEqual(requests)
  })

  it('lässt Überzähliges weg', () => {
    expect(parseCardRequest({ type: 'cardApply', messageId: 7, ics: 'BEGIN:VCALENDAR' })).toEqual({
      type: 'cardApply',
      messageId: 7,
    })
  })

  it.each([
    ['nichts', null],
    ['Text', 'card'],
    ['fremde Art', { type: 'showItem' }],
    ['Antwort ohne Mail', { type: 'cardAnswer', answer: 'accepted', calendarId: 'k1' }],
    ['unbekannte Antwort', { type: 'cardAnswer', messageId: 7, answer: 'maybe', calendarId: 'k' }],
    ['Antwort ohne Kalender', { type: 'cardAnswer', messageId: 7, answer: 'accepted' }],
    ['Eintragen ohne Kalender', { type: 'cardSave', messageId: 7 }],
    ['Nummer als Text', { type: 'cardApply', messageId: '7' }],
  ])('verwirft %s', (_name, value) => {
    expect(parseCardRequest(value)).toBeNull()
  })
})
