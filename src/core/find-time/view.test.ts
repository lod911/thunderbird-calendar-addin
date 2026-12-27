import { describe, expect, it } from 'vitest'
import {
  isStartOnly,
  viewAt,
  viewMonth,
  viewRange,
  viewScrolled,
  viewStepped,
  viewSwitched,
  viewTitle,
  viewWeeks,
} from './view'

const at = (month: number, day: number, hour = 0) => new Date(2027, month, day, hour).getTime()
// Dienstag, 12. Januar 2027
const now = at(0, 12, 9)
const DEC_28 = new Date(2026, 11, 28).getTime()
const week = (dayMs: number) => ({ view: 'week', dayMs, weekCount: 1 }) as const
const day = (dayMs: number) => ({ view: 'day', dayMs, weekCount: 1 }) as const
const january = viewAt('month', at(0, 14, 10))

describe('Ansichten in «Zeit finden» (K13.6)', () => {
  it('beginnt am Tag, am Montag oder mit der ersten Woche des Monats', () => {
    expect(viewAt('day', at(0, 14, 10))).toEqual(day(at(0, 14)))
    expect(viewAt('week', at(0, 14, 10))).toEqual(week(at(0, 11)))
    expect(january).toEqual({ view: 'month', dayMs: DEC_28, weekCount: 5 })
  })

  it('zeigt einen Tag, sieben Tage oder die ganzen Wochen des Monats', () => {
    expect(viewRange(day(at(0, 14)))).toEqual({ startMs: at(0, 14), endMs: at(0, 15) })
    expect(viewRange(week(at(0, 13)))).toEqual({ startMs: at(0, 13), endMs: at(0, 20) })
    expect(viewRange(january)).toEqual({ startMs: DEC_28, endMs: at(1, 1) })
    expect(viewWeeks(january)).toEqual([DEC_28, at(0, 4), at(0, 11), at(0, 18), at(0, 25)])
  })

  it('blättert um einen Tag, eine Woche oder einen Monat', () => {
    expect(viewStepped(day(at(0, 14)), 1)).toEqual(day(at(0, 15)))
    expect(viewStepped(week(at(0, 11)), 1)).toEqual(week(at(0, 18)))
    expect(viewStepped(week(at(0, 11)), -1)).toEqual(week(at(0, 4)))
    expect(viewStepped(january, -1)).toEqual(viewAt('month', new Date(2026, 11, 1).getTime()))
    expect(viewStepped(january, 1)).toEqual({ view: 'month', dayMs: at(1, 1), weekCount: 4 })
  })

  it('rastet nach dem tageweisen Scrollen mit den Pfeilen wieder auf Montag ein', () => {
    expect(viewStepped(week(at(0, 13)), 1)).toEqual(week(at(0, 18)))
    expect(viewStepped(week(at(0, 13)), -1)).toEqual(week(at(0, 11)))
  })

  it('bleibt beim Wechsel der Ansicht bei heute, wenn heute zu sehen ist', () => {
    expect(viewSwitched(week(at(0, 11)), 'day', now)).toEqual(day(at(0, 12)))
    expect(viewSwitched(january, 'week', now)).toEqual(week(at(0, 11)))
    expect(viewSwitched(week(at(0, 11)), 'month', now)).toEqual(january)
  })

  it('bleibt sonst bei dem, was gezeigt war', () => {
    expect(viewSwitched(week(at(1, 8)), 'day', now)).toEqual(day(at(1, 8)))
    expect(viewSwitched(viewAt('month', at(2, 10)), 'week', now)).toEqual(week(at(2, 1)))
    expect(viewSwitched(day(at(4, 20)), 'month', now)).toEqual(viewAt('month', at(4, 1)))
    // 29. März bis 4. April: Der grössere Teil der Woche liegt im April
    expect(viewSwitched(week(at(2, 29)), 'month', now)).toEqual(viewAt('month', at(3, 1)))
  })

  it('nennt im Titel, was zu sehen ist', () => {
    expect(viewTitle(day(at(0, 14)))).toBe('Do. 14. Januar 2027')
    expect(viewTitle(week(at(0, 18)))).toBe('18.–24. Januar · KW 3')
    expect(viewTitle(week(at(0, 13)))).toBe('13.–19. Januar · KW 2/3')
    expect(viewTitle(january)).toBe('Januar 2027')
  })
})

describe('Scrollen mit der Maus wie in «Planen» (K14.1)', () => {
  it('wandert in der Woche um einen Tag', () => {
    expect(viewScrolled(week(at(0, 11)), 1)).toEqual(week(at(0, 12)))
    expect(viewScrolled(week(at(0, 11)), -1)).toEqual(week(at(0, 10)))
  })

  it('läuft im Monat wochenweise weiter; gleich viele Wochen bleiben sichtbar', () => {
    const scrolled = viewScrolled(january, 1)

    expect(scrolled).toEqual({ view: 'month', dayMs: at(0, 4), weekCount: 5 })
    expect(viewRange(scrolled)).toEqual({ startMs: at(0, 4), endMs: at(1, 8) })
    expect(viewScrolled(january, -1).dayMs).toBe(new Date(2026, 11, 21).getTime())
  })

  it('nennt im Titel den Monat, von dem am meisten zu sehen ist', () => {
    const twoOn = viewScrolled(viewScrolled(january, 1), 1)
    expect(viewTitle(twoOn)).toBe('Januar 2027')
    expect(viewMonth(twoOn)).toBe(at(0, 1))

    const threeOn = viewScrolled(twoOn, 1)
    expect(viewTitle(threeOn)).toBe('Februar 2027')
    expect(viewMonth(threeOn)).toBe(at(1, 1))
  })

  it('zeigt mit den Pfeilen wieder ganze Monate', () => {
    const scrolled = viewScrolled(january, 1)

    expect(viewStepped(scrolled, 1)).toEqual(viewAt('month', at(1, 1)))
    expect(viewStepped(scrolled, -1)).toEqual(viewAt('month', new Date(2026, 11, 1).getTime()))
  })

  it('führt aus dem gescrollten Monat in die Woche seines Monats', () => {
    const march = viewAt('month', at(2, 10))

    expect(viewSwitched(viewScrolled(march, 1), 'week', now)).toEqual(week(at(2, 1)))
    expect(viewSwitched(viewScrolled(march, 1), 'day', now)).toEqual(day(at(2, 1)))
  })
})

describe('Vorgabe für «Nur Startzeit» (K13.4)', () => {
  it('gilt nie, nur im Monat oder überall', () => {
    expect(isStartOnly('never', 'month')).toBe(false)
    expect(isStartOnly('month', 'month')).toBe(true)
    expect(isStartOnly('month', 'week')).toBe(false)
    expect(isStartOnly('always', 'day')).toBe(true)
  })
})
