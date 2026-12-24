import { describe, expect, it } from 'vitest'
import { item } from '../../../tests/support/items'
import { densityLevel, eventCount, miniMonthCells } from './mini-month'

const at = (month: number, day: number, hour = 0) => new Date(2027, month, day, hour).getTime()

describe('Zellen eines Monats der Monatsleiste', () => {
  it('beginnt am Montag der ersten Woche und endet mit der letzten Woche des Monats', () => {
    const cells = miniMonthCells(at(0, 12), true)

    expect(cells).toHaveLength(35)
    expect(cells[0]).toEqual({ dayMs: new Date(2026, 11, 28).getTime(), isOther: true })
    expect(cells[4]).toEqual({ dayMs: at(0, 1), isOther: false })
    expect(cells[34]).toEqual({ dayMs: at(0, 31), isOther: false })
  })

  it('lässt die Tage anderer Monate leer, wenn mehrere Monate untereinander stehen', () => {
    const cells = miniMonthCells(at(0, 12), false)

    expect(cells.slice(0, 4)).toEqual([null, null, null, null])
    expect(cells[4]).toEqual({ dayMs: at(0, 1), isOther: false })
  })

  it('zeigt eine sechste Woche nur, soweit der Monat hineinreicht', () => {
    const cells = miniMonthCells(at(4, 10), true)

    expect(cells[35]).toEqual({ dayMs: at(4, 31), isOther: false })
    expect(cells).toHaveLength(36)
  })
})

describe('Farbstufe eines Tages', () => {
  it('kennt keine, wenige (1 bis 2) und viele (ab 3) Termine', () => {
    expect([0, 1, 2, 3, 8].map(densityLevel)).toEqual([0, 1, 1, 2, 2])
  })

  it('zählt Termine, auch mehrtägige, aber keine Aufgaben', () => {
    const items = [
      item({ startMs: at(0, 13, 9), endMs: at(0, 13, 10) }),
      item({ startMs: at(0, 12), endMs: at(0, 15), isAllDay: true }),
      item({ type: 'task', startMs: at(0, 13, 11), endMs: at(0, 13, 12) }),
      item({ startMs: at(0, 14, 9), endMs: at(0, 14, 10) }),
    ]

    expect(eventCount(items, at(0, 13))).toBe(2)
    expect(eventCount(items, at(0, 14))).toBe(2)
    expect(eventCount(items, at(0, 15))).toBe(0)
    expect(eventCount(items, at(0, 11))).toBe(0)
  })
})
