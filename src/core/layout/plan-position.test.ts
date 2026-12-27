import { describe, expect, it } from 'vitest'
import {
  anchorMonth,
  miniStepped,
  positionAt,
  rangeOf,
  scrolled,
  stepped,
  switched,
  todayPosition,
} from './plan-position'

const at = (month: number, day: number, hour = 0) => new Date(2027, month, day, hour).getTime()
const today = at(0, 12, 9)

describe('Was der Bereich Planen zeigt', () => {
  it('beginnt in der Woche am Montag und zeigt sieben Tage', () => {
    const week = positionAt('week', today)

    expect(week).toEqual({ view: 'week', firstDayMs: at(0, 11), weekCount: 1 })
    expect(rangeOf(week)).toEqual({ startMs: at(0, 11), endMs: at(0, 18) })
  })

  it('zeigt im Monat alle Wochen, die der Monat berührt', () => {
    const month = positionAt('month', today)

    expect(month).toEqual({
      view: 'month',
      firstDayMs: new Date(2026, 11, 28).getTime(),
      weekCount: 5,
    })
    expect(anchorMonth(month)).toBe(at(0, 1))
    expect(positionAt('month', at(1, 10)).weekCount).toBe(4)
    expect(positionAt('month', at(4, 10)).weekCount).toBe(6)
  })
})

describe('Blättern', () => {
  it('geht in der Woche um sieben Tage und rastet auf Montag ein', () => {
    const shifted = { ...positionAt('week', today), firstDayMs: at(0, 13) }

    expect(stepped(positionAt('week', today), 1).firstDayMs).toBe(at(0, 18))
    expect(stepped(shifted, 1).firstDayMs).toBe(at(0, 18))
    expect(stepped(shifted, -1).firstDayMs).toBe(at(0, 11))
    expect(stepped(positionAt('week', today), -1).firstDayMs).toBe(at(0, 4))
  })

  it('geht im Monat um einen ganzen Monat', () => {
    const february = stepped(positionAt('month', today), 1)

    expect(february).toEqual({ view: 'month', firstDayMs: at(1, 1), weekCount: 4 })
    expect(anchorMonth(stepped(february, -1))).toBe(at(0, 1))
  })

  it('führt mit den Pfeilen der Monatsleiste in die erste ganze Woche des Monats', () => {
    const week = positionAt('week', today)

    expect(miniStepped(week, 1).firstDayMs).toBe(at(1, 1))
    expect(miniStepped(week, -1).firstDayMs).toBe(new Date(2026, 11, 7).getTime())
    expect(anchorMonth(miniStepped(positionAt('month', today), 1))).toBe(at(1, 1))
  })
})

describe('Scrollen', () => {
  it('wandert in der Woche um einen Tag', () => {
    expect(scrolled(positionAt('week', today), 1).firstDayMs).toBe(at(0, 12))
    expect(scrolled(positionAt('week', today), -1).firstDayMs).toBe(at(0, 10))
  })

  it('wandert im Monat um eine Woche und nennt den Monat mit den meisten Tagen', () => {
    let month = scrolled(positionAt('month', today), 1)
    expect(month).toMatchObject({ firstDayMs: at(0, 4), weekCount: 5 })
    expect(anchorMonth(month)).toBe(at(0, 1))

    month = scrolled(scrolled(month, 1), 1)
    expect(month.firstDayMs).toBe(at(0, 18))
    expect(anchorMonth(month)).toBe(at(1, 1))
  })
})

describe('Ansicht wechseln', () => {
  it('führt vom Monat in die Woche von heute, wenn heute zu sehen ist', () => {
    expect(switched(positionAt('month', today), 'week', today).firstDayMs).toBe(at(0, 11))
  })

  it('führt sonst in die erste Woche des Monats', () => {
    const march = positionAt('month', at(2, 10))

    expect(switched(march, 'week', today).firstDayMs).toBe(at(2, 1))
  })

  it('zeigt den Monat der gezeigten Woche', () => {
    expect(anchorMonth(switched(positionAt('week', at(1, 10)), 'month', today))).toBe(at(1, 1))
  })

  it('behält zwischen Woche und Tagesspalten die gezeigten Tage', () => {
    const shifted = { ...positionAt('week', today), firstDayMs: at(0, 13) }

    expect(switched(shifted, 'dayColumns', today)).toEqual({ ...shifted, view: 'dayColumns' })
  })
})

describe('Lage von heute (R8, R9)', () => {
  const floating = { week: 'center', dayColumns: 'left' } as const

  it('zeigt heute je Ansicht in der Mitte, ganz links oder in der Kalenderwoche', () => {
    expect(todayPosition('week', today, floating).firstDayMs).toBe(at(0, 9))
    expect(todayPosition('dayColumns', today, floating).firstDayMs).toBe(at(0, 12))
    const monday = { week: 'monday', dayColumns: 'monday' } as const
    expect(todayPosition('week', today, monday)).toEqual(positionAt('week', today))
  })

  it('ändert am Monat nichts', () => {
    expect(todayPosition('month', today, floating)).toEqual(positionAt('month', today))
  })

  it('rechnet über die Zeitumstellung in ganzen Tagen', () => {
    // Am 28. März 2027 beginnt die Sommerzeit
    expect(todayPosition('week', at(2, 30, 9), floating).firstDayMs).toBe(at(2, 27))
  })

  it('führt mit den Pfeilen in die Kalenderwochen', () => {
    const week = todayPosition('week', today, floating)

    expect(stepped(week, 1).firstDayMs).toBe(at(0, 11))
    expect(stepped(week, -1).firstDayMs).toBe(at(0, 4))
  })

  it('wechselt zwischen Woche und Tagesspalten in deren eigene Lage, solange heute gezeigt ist', () => {
    const week = todayPosition('week', today, floating)

    expect(switched(week, 'dayColumns', today, floating)).toEqual(
      todayPosition('dayColumns', today, floating),
    )
  })

  it('behält beim Wechsel die Tage, zu denen geblättert wurde', () => {
    const next = stepped(todayPosition('week', today, floating), 1)

    expect(switched(next, 'dayColumns', today, floating).firstDayMs).toBe(next.firstDayMs)
  })

  it('führt vom Monat in die eigene Lage, wenn heute zu sehen ist', () => {
    expect(switched(positionAt('month', today), 'week', today, floating).firstDayMs).toBe(at(0, 9))
  })
})
