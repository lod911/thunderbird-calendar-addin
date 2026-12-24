import { describe, expect, it } from 'vitest'
import { item } from '../../../tests/support/items'
import { isBar, layoutDay } from './day-grid'

const at = (d: number, h = 0, min = 0) => new Date(2027, 0, d, h, min).getTime()
const DAY = at(12)

const shape = (blocks: ReturnType<typeof layoutDay>) =>
  blocks.map((block) => [
    block.item.id,
    block.startMinute,
    block.endMinute,
    block.column,
    block.columnCount,
  ])

describe('Raster eines Tages', () => {
  it('setzt einen Termin auf seine Minuten', () => {
    const blocks = layoutDay([item({ id: 'a', startMs: at(12, 8, 30), endMs: at(12, 9, 30) })], DAY)

    expect(shape(blocks)).toEqual([['a', 510, 570, 0, 1]])
  })

  it('stellt überlappende Termine nebeneinander', () => {
    const blocks = layoutDay(
      [
        item({ id: 'b', startMs: at(12, 9, 30), endMs: at(12, 10, 30) }),
        item({ id: 'a', startMs: at(12, 9), endMs: at(12, 10) }),
        item({ id: 'c', startMs: at(12, 10), endMs: at(12, 11) }),
      ],
      DAY,
    )

    expect(shape(blocks)).toEqual([
      ['a', 540, 600, 0, 2],
      ['b', 570, 630, 1, 2],
      ['c', 600, 660, 0, 2],
    ])
  })

  it('beginnt nach einer Lücke wieder mit voller Breite', () => {
    const blocks = layoutDay(
      [
        item({ id: 'a', startMs: at(12, 9), endMs: at(12, 10) }),
        item({ id: 'b', startMs: at(12, 9), endMs: at(12, 10) }),
        item({ id: 'c', startMs: at(12, 14), endMs: at(12, 15) }),
      ],
      DAY,
    )

    expect(shape(blocks)[2]).toEqual(['c', 840, 900, 0, 1])
  })

  it('gibt einem Eintrag ohne Dauer eine halbe Stunde Platz', () => {
    const blocks = layoutDay(
      [
        item({ id: 'aufgabe', type: 'task', startMs: at(12, 8), endMs: at(12, 8) }),
        item({ id: 'termin', startMs: at(12, 8, 15), endMs: at(12, 9) }),
      ],
      DAY,
    )

    expect(shape(blocks)).toEqual([
      ['aufgabe', 480, 510, 0, 2],
      ['termin', 495, 540, 1, 2],
    ])
  })

  it('teilt einen Termin über Mitternacht auf beide Tage auf', () => {
    const night = item({ id: 'n', startMs: at(12, 22), endMs: at(13, 2) })

    const [first] = layoutDay([night], at(12))
    const [second] = layoutDay([night], at(13))

    expect([first?.startMinute, first?.endMinute, first?.continuesAfter]).toEqual([
      1320,
      1440,
      true,
    ])
    expect([second?.startMinute, second?.endMinute, second?.continuesBefore]).toEqual([
      0,
      120,
      true,
    ])
  })

  it('lässt ganztägige, mehrtägige, ungeplante und fremde Tage weg', () => {
    const blocks = layoutDay(
      [
        item({ id: 'ganz', startMs: at(12), endMs: at(13), isAllDay: true }),
        item({ id: 'lang', startMs: at(11, 10), endMs: at(13, 10) }),
        item({ id: 'ungeplant', type: 'task', startMs: null, endMs: null }),
        item({ id: 'gestern', startMs: at(11, 9), endMs: at(11, 10) }),
        item({ id: 'bis-mitternacht', startMs: at(11, 22), endMs: at(12) }),
      ],
      DAY,
    )

    expect(blocks).toEqual([])
  })
})

describe('Balken statt Block', () => {
  it('gilt für ganztägige Einträge und für Termine ab 24 Stunden', () => {
    expect(isBar(item({ startMs: at(12), endMs: at(13), isAllDay: true }))).toBe(true)
    expect(isBar(item({ startMs: at(12, 10), endMs: at(13, 10) }))).toBe(true)
    expect(isBar(item({ startMs: at(12, 22), endMs: at(13, 2) }))).toBe(false)
    expect(isBar(item({ type: 'task', startMs: null, endMs: null }))).toBe(false)
  })
})
