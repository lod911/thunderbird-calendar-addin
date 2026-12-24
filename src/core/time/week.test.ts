import { describe, expect, it } from 'vitest'
import { addDays, startOfWeek } from './week'

const local = (month: number, day: number, hour = 0, minute = 0) =>
  new Date(2027, month - 1, day, hour, minute).getTime()

describe('startOfWeek', () => {
  it('liefert den Montag um Mitternacht (Ortszeit)', () => {
    expect(startOfWeek(local(3, 10, 15, 30))).toBe(local(3, 8))
  })

  it('zählt den Sonntag zur Woche davor', () => {
    expect(startOfWeek(local(3, 14, 23, 59))).toBe(local(3, 8))
  })

  it('lässt den Montag um Mitternacht stehen', () => {
    expect(startOfWeek(local(3, 8))).toBe(local(3, 8))
  })
})

describe('addDays', () => {
  it('rechnet mit Kalendertagen, auch über die Zeitumstellung hinweg', () => {
    expect(addDays(local(3, 22), 7)).toBe(local(3, 29))
  })

  it('geht mit negativen Zahlen zurück', () => {
    expect(addDays(local(3, 1), -1)).toBe(local(2, 28))
  })
})
