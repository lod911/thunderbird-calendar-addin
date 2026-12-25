import { describe, expect, it } from 'vitest'
import { calendar } from '../../../tests/support/items'
import { DEFAULT_SETTINGS } from '../settings/settings'
import type { DraftContext } from './draft'
import { spotLabel, spotMinute, spotTimes } from './spot'

const at = (day: number, hour = 0, minute = 0) => new Date(2027, 0, day, hour, minute).getTime()
const context = (settings: Partial<DraftContext['settings']> = {}): DraftContext => ({
  settings: { ...DEFAULT_SETTINGS, ...settings },
  calendars: [calendar()],
  nowMs: at(12, 9, 40),
})
const t = (key: string) => (key === 'allDay' ? 'ganztägig' : key)

describe('Neuer Eintrag an der Stelle des Rechtsklicks', () => {
  it('beginnt im Zeitraster zur halben Stunde, in die geklickt wurde', () => {
    expect(spotMinute(10 * 60 + 14)).toBe(10 * 60)
    expect(spotMinute(10 * 60 + 31)).toBe(10 * 60 + 30)
    expect(spotMinute(-5)).toBe(0)
    expect(spotMinute(24 * 60 + 10)).toBe(23 * 60 + 30)
  })

  it('dauert als Termin eine Stunde', () => {
    expect(spotTimes('event', { kind: 'time', dayMs: at(13), minute: 600 }, context())).toEqual({
      isAllDay: false,
      startMs: at(13, 10),
      endMs: at(13, 11),
    })
  })

  it('dauert als Aufgabe so lange wie der Standard-Aufwand', () => {
    const times = spotTimes('task', { kind: 'time', dayMs: at(13), minute: 600 }, context())
    expect(times).toMatchObject({ isAllDay: false, startMs: at(13, 10) })
    expect(times.endMs).toBe(at(13, 10, 30))
  })

  it('ist in der Zeile «ganztägig» ganztägig, was auch immer eingestellt ist', () => {
    expect(
      spotTimes('event', { kind: 'allDay', dayMs: at(13) }, context({ newEventStart: 540 })),
    ).toEqual({ isAllDay: true, startMs: at(13), endMs: at(14) })
  })

  it('nimmt an einem Tag ohne Uhrzeit (Tagesspalten, Monat) den eingestellten Beginn', () => {
    expect(spotTimes('event', { kind: 'day', dayMs: at(13) }, context())).toEqual({
      isAllDay: true,
      startMs: at(13),
      endMs: at(14),
    })
    expect(
      spotTimes('event', { kind: 'day', dayMs: at(13) }, context({ newEventStart: 540 })),
    ).toEqual({ isAllDay: false, startMs: at(13, 9), endMs: at(13, 10) })
    expect(spotTimes('task', { kind: 'day', dayMs: at(13) }, context())).toMatchObject({
      isAllDay: false,
      startMs: at(13, 8),
    })
  })

  it('nennt die Stelle im Titel des Menüs', () => {
    expect(spotLabel({ kind: 'time', dayMs: at(13), minute: 630 }, t)).toBe('Mi. 13. Januar, 10:30')
    expect(spotLabel({ kind: 'allDay', dayMs: at(13) }, t)).toBe('Mi. 13. Januar, ganztägig')
    expect(spotLabel({ kind: 'day', dayMs: at(13) }, t)).toBe('Mi. 13. Januar')
  })
})
