import { describe, expect, it } from 'vitest'
import { item } from '../../../tests/support/items'
import { fittingLanes, layoutBars, monthWeeks } from './bars'

const at = (d: number, h = 0, min = 0) => new Date(2027, 0, d, h, min).getTime()
const MONDAY = at(11)

const shape = (segments: ReturnType<typeof layoutBars>) =>
  segments.map((s) => [s.item.id, s.firstColumn, s.lastColumn, s.lane])

describe('Balken einer Woche', () => {
  it('zieht einen mehrtägigen Termin als einen Balken durch', () => {
    const ski = item({ id: 'ski', startMs: at(16), endMs: at(18), isAllDay: true })

    expect(shape(layoutBars([ski], MONDAY, 7))).toEqual([['ski', 5, 6, 0]])
  })

  it('rechnet das Ende ganztägiger Einträge als exklusiv', () => {
    const fair = item({ id: 'messe', startMs: at(14), endMs: at(16), isAllDay: true })

    expect(shape(layoutBars([fair], MONDAY, 7))).toEqual([['messe', 3, 4, 0]])
  })

  it('zeigt eine ganztägige Aufgabe mit nur einem Datum an ihrem Tag', () => {
    const task = item({ id: 't', type: 'task', startMs: at(13), endMs: at(13), isAllDay: true })

    expect(shape(layoutBars([task], MONDAY, 7))).toEqual([['t', 2, 2, 0]])
  })

  it('schneidet am Rand der Woche ab und merkt sich, dass es weitergeht', () => {
    const holiday = item({ id: 'f', startMs: at(9), endMs: at(20), isAllDay: true })

    const [segment] = layoutBars([holiday], MONDAY, 7)

    expect([segment?.firstColumn, segment?.lastColumn]).toEqual([0, 6])
    expect([segment?.continuesBefore, segment?.continuesAfter]).toEqual([true, true])
  })

  it('stapelt Balken, die sich überschneiden, und füllt Lücken auf', () => {
    const segments = layoutBars(
      [
        item({ id: 'kurz', startMs: at(12), endMs: at(13), isAllDay: true }),
        item({ id: 'lang', startMs: at(11), endMs: at(15), isAllDay: true }),
        item({ id: 'spaet', startMs: at(16), endMs: at(17), isAllDay: true }),
      ],
      MONDAY,
      7,
    )

    expect(shape(segments)).toEqual([
      ['lang', 0, 3, 0],
      ['kurz', 1, 1, 1],
      ['spaet', 5, 5, 0],
    ])
  })

  it('nimmt in der Zeile «ganztägig» nur Ganztägiges und Termine ab 24 Stunden', () => {
    const segments = layoutBars(
      [
        item({ id: 'termin', startMs: at(12, 9), endMs: at(12, 10) }),
        item({ id: 'kurs', startMs: at(12, 9), endMs: at(14, 17) }),
        item({ id: 'ungeplant', type: 'task', startMs: null, endMs: null }),
        item({ id: 'naechste-woche', startMs: at(18), endMs: at(19), isAllDay: true }),
      ],
      MONDAY,
      7,
    )

    expect(shape(segments)).toEqual([['kurs', 1, 3, 0]])
  })

  it('zeigt im Monat auch Termine mit Uhrzeit, Ganztägiges zuoberst', () => {
    const segments = layoutBars(
      [
        item({ id: 'termin', startMs: at(12, 9), endMs: at(12, 10) }),
        item({ id: 'ganz', startMs: at(12), endMs: at(13), isAllDay: true }),
        item({ id: 'frueh', startMs: at(12, 7), endMs: at(12, 8) }),
      ],
      MONDAY,
      7,
      { withTimed: true },
    )

    expect(shape(segments)).toEqual([
      ['ganz', 1, 1, 0],
      ['frueh', 1, 1, 1],
      ['termin', 1, 1, 2],
    ])
  })
})

describe('Wochen eines Monats', () => {
  it('beginnen am Montag und decken den ganzen Monat', () => {
    expect(monthWeeks(at(12))).toEqual([
      new Date(2026, 11, 28).getTime(),
      at(4),
      at(11),
      at(18),
      at(25),
    ])
  })

  it('sind es vier, wenn der Februar am Montag beginnt', () => {
    expect(monthWeeks(new Date(2027, 1, 10).getTime())).toHaveLength(4)
  })

  it('sind es sechs, wenn der Monat spät beginnt', () => {
    expect(monthWeeks(new Date(2027, 4, 10).getTime())).toHaveLength(6)
  })
})

describe('Balken, die in eine Monatszeile passen', () => {
  it('zeigt alle, wenn die Zeile hoch genug ist', () => {
    expect(fittingLanes(145, 3)).toBe(3)
    expect(fittingLanes(107, 3)).toBe(3)
  })

  it('füllt die Zeile: so viele, wie in ihrer Höhe Platz haben', () => {
    expect(fittingLanes(400, 6)).toBe(6)
    expect(fittingLanes(190, 5)).toBe(5)
    expect(fittingLanes(400, 20)).toBe(14)
  })

  it('lässt Platz für «+n weitere», sobald nicht alle passen', () => {
    expect(fittingLanes(145, 5)).toBe(5)
    expect(fittingLanes(145, 6)).toBe(4)
  })

  it('lässt in einer niedrigen Zeile Platz für «+n weitere»', () => {
    expect(fittingLanes(107, 4)).toBe(2)
  })

  it('zeigt immer mindestens einen', () => {
    expect(fittingLanes(40, 5)).toBe(1)
  })
})
