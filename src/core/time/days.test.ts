import { describe, expect, it } from 'vitest'
import {
  addMonths,
  atMinutes,
  dayDiff,
  isoDate,
  isoWeek,
  isSameDay,
  minutesOfDay,
  parseIsoDate,
  startOfDay,
  startOfMonth,
} from './days'

const at = (y: number, m: number, d: number, h = 0, min = 0) =>
  new Date(y, m - 1, d, h, min).getTime()

describe('Rechnen mit Tagen', () => {
  it('findet die Mitternacht des Tages', () => {
    expect(startOfDay(at(2027, 1, 12, 9, 40))).toBe(at(2027, 1, 12))
  })

  it('erkennt denselben Kalendertag', () => {
    expect(isSameDay(at(2027, 1, 12, 0, 0), at(2027, 1, 12, 23, 59))).toBe(true)
    expect(isSameDay(at(2027, 1, 12, 23, 59), at(2027, 1, 13, 0, 0))).toBe(false)
  })

  it('zählt Kalendertage, auch über die Zeitumstellung hinweg', () => {
    expect(dayDiff(at(2027, 3, 29, 8), at(2027, 3, 27, 22))).toBe(2)
    expect(dayDiff(at(2027, 1, 11), at(2027, 1, 12, 15))).toBe(-1)
  })

  it('liefert die Minuten seit Mitternacht', () => {
    expect(minutesOfDay(at(2027, 1, 12, 9, 40))).toBe(580)
  })

  it('setzt eine Uhrzeit auf einen Tag', () => {
    expect(atMinutes(at(2027, 1, 12, 17, 5), 8 * 60 + 30)).toBe(at(2027, 1, 12, 8, 30))
  })

  it('findet den Ersten des Monats und springt um ganze Monate', () => {
    expect(startOfMonth(at(2027, 1, 31, 12))).toBe(at(2027, 1, 1))
    expect(addMonths(at(2027, 1, 31, 12), 1)).toBe(at(2027, 2, 1))
    expect(addMonths(at(2027, 1, 15), -2)).toBe(at(2026, 11, 1))
  })

  it('schreibt und liest einen Tag als Jahr-Monat-Tag', () => {
    expect(isoDate(at(2027, 1, 5, 23, 59))).toBe('2027-01-05')
    expect(parseIsoDate('2027-01-05')).toBe(at(2027, 1, 5))
  })

  it('nennt die Kalenderwoche nach ISO 8601', () => {
    expect(isoWeek(at(2027, 1, 11))).toBe(2)
    expect(isoWeek(at(2027, 1, 3))).toBe(53)
    expect(isoWeek(at(2026, 12, 28))).toBe(53)
    expect(isoWeek(at(2025, 12, 29))).toBe(1)
  })
})
