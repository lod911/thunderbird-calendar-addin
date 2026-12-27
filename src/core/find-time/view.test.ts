import { describe, expect, it } from 'vitest'
import { isStartOnly, viewRange, viewStart, viewStepped, viewSwitched, viewTitle } from './view'

const at = (month: number, day: number, hour = 0) => new Date(2027, month, day, hour).getTime()
// Dienstag, 12. Januar 2027
const now = at(0, 12, 9)

describe('Ansichten in «Zeit finden» (K13.6)', () => {
  it('beginnt am Tag, am Montag oder am Ersten des Monats', () => {
    expect(viewStart('day', at(0, 14, 10))).toBe(at(0, 14))
    expect(viewStart('week', at(0, 14, 10))).toBe(at(0, 11))
    expect(viewStart('month', at(0, 14, 10))).toBe(at(0, 1))
  })

  it('zeigt einen Tag, sieben Tage oder die ganzen Wochen des Monats', () => {
    expect(viewRange('day', at(0, 14))).toEqual({ startMs: at(0, 14), endMs: at(0, 15) })
    expect(viewRange('week', at(0, 13))).toEqual({ startMs: at(0, 13), endMs: at(0, 20) })
    const month = viewRange('month', at(0, 1))
    expect(month.startMs).toBe(new Date(2026, 11, 28).getTime())
    expect(month.endMs).toBeGreaterThanOrEqual(at(1, 1))
  })

  it('blättert um einen Tag, eine Woche oder einen Monat', () => {
    expect(viewStepped('day', at(0, 14), 1)).toBe(at(0, 15))
    expect(viewStepped('week', at(0, 11), 1)).toBe(at(0, 18))
    expect(viewStepped('week', at(0, 11), -1)).toBe(at(0, 4))
    expect(viewStepped('month', at(0, 1), -1)).toBe(new Date(2026, 11, 1).getTime())
  })

  it('rastet nach dem tageweisen Scrollen mit den Pfeilen wieder auf Montag ein', () => {
    expect(viewStepped('week', at(0, 13), 1)).toBe(at(0, 18))
    expect(viewStepped('week', at(0, 13), -1)).toBe(at(0, 11))
  })

  it('bleibt beim Wechsel der Ansicht bei heute, wenn heute zu sehen ist', () => {
    expect(viewSwitched('week', 'day', at(0, 11), now)).toBe(at(0, 12))
    expect(viewSwitched('month', 'week', at(0, 1), now)).toBe(at(0, 11))
    expect(viewSwitched('week', 'month', at(0, 11), now)).toBe(at(0, 1))
  })

  it('bleibt sonst bei dem, was gezeigt war', () => {
    expect(viewSwitched('week', 'day', at(1, 8), now)).toBe(at(1, 8))
    expect(viewSwitched('month', 'week', at(2, 1), now)).toBe(at(2, 1))
    expect(viewSwitched('day', 'month', at(4, 20), now)).toBe(at(4, 1))
    // 29. März bis 4. April: Der grössere Teil der Woche liegt im April
    expect(viewSwitched('week', 'month', at(2, 29), now)).toBe(at(3, 1))
  })

  it('nennt im Titel, was zu sehen ist', () => {
    expect(viewTitle('day', at(0, 14))).toBe('Do. 14. Januar 2027')
    expect(viewTitle('week', at(0, 18))).toBe('18.–24. Januar · KW 3')
    expect(viewTitle('week', at(0, 13))).toBe('13.–19. Januar · KW 2/3')
    expect(viewTitle('month', at(0, 1))).toBe('Januar 2027')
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
