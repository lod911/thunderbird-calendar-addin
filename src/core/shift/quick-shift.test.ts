// V126: die Verschiebe-Knöpfe ausserhalb des seitlichen Feldes (Menü, Heute, Erinnerung, Befehle).
import { describe, expect, it } from 'vitest'
import { calendar, item } from '../../../tests/support/items'
import type { DraftContext } from '../panel/draft'
import { DEFAULT_SETTINGS } from '../settings/settings'
import { quickShift, quickShiftMinute } from './quick-shift'

const at = (day: number, hour = 0, minute = 0) => new Date(2027, 0, day, hour, minute).getTime()
const context = (settings: Partial<DraftContext['settings']> = {}): DraftContext => ({
  settings: { ...DEFAULT_SETTINGS, ...settings },
  calendars: [calendar()],
  // Dienstag, 12. Januar 2027
  nowMs: at(12, 9, 40),
})
const meeting = (fields = {}) =>
  item({ id: 'sitzung', title: 'Sitzung', startMs: at(12, 13), endMs: at(12, 14, 30), ...fields })
const chore = (fields = {}) =>
  item({ id: 'belege', type: 'task', startMs: at(12, 10), endMs: at(12, 10, 30), ...fields })

describe('Verschiebe-Knöpfe ausserhalb des Feldes (V126)', () => {
  it('setzen auf die Zeit aus «Neue Aufgabe beginnt», bei Aufgaben und Terminen', () => {
    expect(quickShiftMinute(chore(), context().settings)).toBe(8 * 60)
    expect(quickShiftMinute(meeting(), context().settings)).toBe(8 * 60)
    expect(quickShiftMinute(meeting(), context({ newTaskStart: 7 * 60 }).settings)).toBe(7 * 60)
  })

  it('verschieben auf diese Zeit; die Dauer bleibt', () => {
    expect(quickShift(meeting(), 'next', context())).toEqual({
      startMs: at(13, 8),
      endMs: at(13, 9, 30),
    })
    expect(quickShift(chore(), 'week', context())).toEqual({
      startMs: at(18, 8),
      endMs: at(18, 8, 30),
    })
  })

  it('lassen Ganztägiges ganztägig; der Knopf steht ohne Uhrzeit', () => {
    const fair = meeting({ startMs: at(12), endMs: at(14), isAllDay: true })

    expect(quickShiftMinute(fair, context().settings)).toBeNull()
    expect(quickShift(fair, 'three', context())).toEqual({ startMs: at(15), endMs: at(17) })
  })

  it('steht die Einstellung auf «Ganztägig», behält ein Eintrag mit Uhrzeit seine Uhrzeit', () => {
    const allDay = context({ newTaskStart: 'allDay' })

    expect(quickShiftMinute(meeting(), allDay.settings)).toBeNull()
    expect(quickShift(meeting(), 'next', allDay)).toEqual({
      startMs: at(13, 13),
      endMs: at(13, 14, 30),
    })
  })

  it('plant einen Eintrag ohne Datum mit der Standardzeit ein', () => {
    const loose = chore({ startMs: null, endMs: null, estimateMinutes: 30 })

    expect(quickShift(loose, 'three', context())).toEqual({
      startMs: at(15, 8),
      endMs: at(15, 8, 30),
    })
  })

  it('steht die Einstellung auf «Ganztägig», wird ein Eintrag ohne Datum ganztägig', () => {
    const loose = chore({ startMs: null, endMs: null })

    expect(quickShiftMinute(loose, context({ newTaskStart: 'allDay' }).settings)).toBeNull()
    expect(quickShift(loose, 'next', context({ newTaskStart: 'allDay' }))).toEqual({
      startMs: at(13),
      endMs: at(14),
      isAllDay: true,
    })
  })

  it('rechnet bei Überfälligem ab heute', () => {
    const late = chore({ startMs: at(5, 10), endMs: at(5, 10, 30) })

    expect(quickShift(late, 'next', context())).toEqual({
      startMs: at(13, 8),
      endMs: at(13, 8, 30),
    })
  })
})
