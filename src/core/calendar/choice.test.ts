import { describe, expect, it } from 'vitest'
import { calendar, item } from '../../../tests/support/items'
import {
  defaultCalendarId,
  inheritedHiddenIds,
  listedCalendars,
  visibleItems,
  writableCalendars,
} from './choice'

const work = calendar({ id: 'work', name: 'Arbeit' })
const home = calendar({ id: 'home', name: 'Privat' })
const holidays = calendar({ id: 'holidays', name: 'Feiertage', isReadOnly: true })
const off = calendar({ id: 'off', name: 'Abgeschaltet', isDisabled: true })
const noTasks = calendar({ id: 'events', name: 'Nur Termine', supportsTasks: false })
const all = [holidays, work, off, home, noTasks]

describe('Kalender zur Auswahl', () => {
  it('führt in der Seitenleiste alle eingeschalteten Kalender', () => {
    expect(listedCalendars(all).map((c) => c.id)).toEqual(['holidays', 'work', 'home', 'events'])
  })

  it('bietet für neue Einträge nur beschreibbare Kalender an', () => {
    expect(writableCalendars(all).map((c) => c.id)).toEqual(['work', 'home', 'events'])
  })

  it('bietet für Aufgaben nur Kalender an, die Aufgaben können', () => {
    expect(writableCalendars(all, 'task').map((c) => c.id)).toEqual(['work', 'home'])
  })
})

describe('Kalender für neue Einträge', () => {
  it('ist der gewählte, solange er beschreibbar ist', () => {
    expect(defaultCalendarId(all, 'home')).toBe('home')
  })

  it('ist sonst der erste beschreibbare', () => {
    expect(defaultCalendarId(all, null)).toBe('work')
    expect(defaultCalendarId(all, 'holidays')).toBe('work')
    expect(defaultCalendarId(all, 'gibt-es-nicht')).toBe('work')
  })

  it('weicht bei einer Aufgabe aus, wenn der gewählte keine Aufgaben kann', () => {
    expect(defaultCalendarId(all, 'events', 'task')).toBe('work')
    expect(defaultCalendarId(all, 'events', 'event')).toBe('events')
  })

  it('fehlt, wenn sich kein Kalender beschreiben lässt', () => {
    expect(defaultCalendarId([holidays, off], null)).toBeNull()
  })
})

describe('Haken beim allerersten Start (V95)', () => {
  it('übernimmt, was in Thunderbirds eigenem Kalender abgewählt ist', () => {
    const calendars = [work, { ...home, isShownInThunderbird: false }, holidays]

    expect(inheritedHiddenIds(calendars, [])).toEqual(['home'])
  })

  it('behält, was hier schon abgewählt wurde, und nennt nichts doppelt', () => {
    const calendars = [work, { ...home, isShownInThunderbird: false }]

    expect(inheritedHiddenIds(calendars, ['work', 'home'])).toEqual(['work', 'home'])
  })

  it('blendet nichts aus, wenn Thunderbird nichts dazu sagt', () => {
    const { isShownInThunderbird: _, ...old } = work

    expect(inheritedHiddenIds([old as typeof work], [])).toEqual([])
  })
})

describe('Ausgeblendete Kalender', () => {
  it('zeigt ihre Einträge nicht', () => {
    const items = [item({ id: 'a', calendarId: 'work' }), item({ id: 'b', calendarId: 'home' })]

    expect(visibleItems(items, ['home']).map((i) => i.id)).toEqual(['a'])
    expect(visibleItems(items, [])).toEqual(items)
  })

  it('zeigt eine Einladung nicht, die der User abgesagt hat (V151)', () => {
    const items = [
      item({ id: 'zu', isInvitation: true, ownStatus: 'accepted' }),
      item({ id: 'ab', isInvitation: true, ownStatus: 'declined' }),
      item({ id: 'offen', isInvitation: true, ownStatus: 'pending' }),
    ]

    expect(visibleItems(items, []).map((i) => i.id)).toEqual(['zu', 'offen'])
  })
})
