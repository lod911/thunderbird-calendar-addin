// K12.15: «Eintrag zeigen» von aussen: Ein anderes Linus-Add-in nennt einen Eintrag, und
// Linus-Kalender zeigt ihn im Kalender-Tab oder im Tab «Linus-Aufgaben».
import { describe, expect, it } from 'vitest'
import { item } from '../../../tests/support/items'
import { parseShowItem, showPlace } from './outside'

const ASK = { type: 'showItem', calendarId: 'work', id: 'offerte' }

describe('Die Frage «Eintrag zeigen» lesen', () => {
  it('nimmt Kalender und Kennung; Vorkommen und Ort sind freiwillig', () => {
    expect(parseShowItem(ASK)).toEqual({
      ref: { calendarId: 'work', id: 'offerte', recurrenceId: null },
      target: null,
    })
    expect(parseShowItem({ ...ASK, recurrenceId: '20270113T090000Z', target: 'tasks' })).toEqual({
      ref: { calendarId: 'work', id: 'offerte', recurrenceId: '20270113T090000Z' },
      target: 'tasks',
    })
    expect(parseShowItem({ ...ASK, recurrenceId: null, target: 'calendar' })?.target).toBe(
      'calendar',
    )
  })

  it.each([
    ['ohne Kalender', { type: 'showItem', id: 'offerte' }],
    ['mit leerem Kalender', { ...ASK, calendarId: '' }],
    ['ohne Kennung', { type: 'showItem', calendarId: 'work' }],
    ['mit leerer Kennung', { ...ASK, id: '' }],
    ['mit einer Zahl als Kennung', { ...ASK, id: 7 }],
    ['mit einem Vorkommen, das kein Text ist', { ...ASK, recurrenceId: 20270113 }],
    ['mit leerem Vorkommen', { ...ASK, recurrenceId: '' }],
    ['mit einem Ort, den es nicht gibt', { ...ASK, target: 'mail' }],
    ['mit anderer Art', { ...ASK, type: 'commands' }],
    ['ohne Inhalt', null],
    ['als Text', 'showItem'],
  ])('lehnt eine Frage %s ab', (_what, message) => {
    expect(parseShowItem(message)).toBeNull()
  })
})

describe('Wo der Eintrag gezeigt wird', () => {
  const event = item({ type: 'event' })
  const planned = item({ type: 'task', startMs: 1_000, endMs: 1_000 })
  const dueOnly = item({ type: 'task', startMs: null, endMs: 1_000 })
  const unplanned = item({ type: 'task', startMs: null, endMs: null })

  it('ohne Wunsch: Termine im Kalender-Tab, Aufgaben im Tab «Linus-Aufgaben»', () => {
    expect(showPlace(event, null)).toBe('calendar')
    expect(showPlace(planned, null)).toBe('tasks')
    expect(showPlace(unplanned, null)).toBe('tasks')
  })

  it('zeigt eine Aufgabe mit Datum auf Wunsch im Kalender-Tab', () => {
    expect(showPlace(planned, 'calendar')).toBe('calendar')
    expect(showPlace(dueOnly, 'calendar')).toBe('calendar')
    expect(showPlace(planned, 'tasks')).toBe('tasks')
  })

  it('zeigt, was am gewünschten Ort nicht stehen kann, am anderen', () => {
    // Ein Termin steht in keiner Aufgabentabelle, eine Aufgabe ohne Datum in keiner Woche
    expect(showPlace(event, 'tasks')).toBe('calendar')
    expect(showPlace(unplanned, 'calendar')).toBe('tasks')
  })
})
