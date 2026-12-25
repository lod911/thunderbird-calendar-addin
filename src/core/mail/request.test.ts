import { describe, expect, it } from 'vitest'
import type { QuickAction } from '../quick/quick'
import { mailRequestQuery, parseMailRequest } from './request'

describe('Wunsch ans Fenster bei der Mail', () => {
  it('trägt Mail und Art', () => {
    const query = mailRequestQuery({ messageId: 42, type: 'event' })

    expect(query).toBe('?mail=42&type=event')
    expect(parseMailRequest(query)).toEqual({ messageId: 42, type: 'event' })
  })

  it('trägt eine Schnellaktion mit Regel, Uhrzeit und Kalender (V162)', () => {
    const quick: QuickAction = {
      type: 'task',
      rule: 'days3',
      minute: 14 * 60,
      calendarId: 'moz-storage-calendar://?id=1&x=ä',
    }

    const query = mailRequestQuery({ messageId: 42, type: 'task', quick })

    expect(parseMailRequest(query)).toEqual({ messageId: 42, type: 'task', quick })
  })

  it('trägt eine ganztägige Schnellaktion im Standardkalender', () => {
    const quick: QuickAction = { type: 'event', rule: 'friday', minute: null, calendarId: null }

    const query = mailRequestQuery({ messageId: 7, type: 'event', quick })

    expect(query).toBe('?mail=7&type=event&quick=friday.allDay')
    expect(parseMailRequest(query)).toEqual({ messageId: 7, type: 'event', quick })
  })

  it('verwirft, was nicht stimmt', () => {
    expect(parseMailRequest('')).toBeNull()
    expect(parseMailRequest('?mail=x&type=task')).toBeNull()
    expect(parseMailRequest('?mail=4&type=note')).toBeNull()
    expect(parseMailRequest('?mail=4&type=task&quick=someday.480')).toBeNull()
    expect(parseMailRequest('?mail=4&type=task&quick=next.1440')).toBeNull()
    expect(parseMailRequest('?mail=4&type=task&quick=next.-5')).toBeNull()
    expect(parseMailRequest('?mail=4&type=task&quick=next')).toBeNull()
  })
})
