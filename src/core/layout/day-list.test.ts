import { describe, expect, it } from 'vitest'
import { item } from '../../../tests/support/items'
import { countDay, itemsOnDay } from './day-list'

const at = (d: number, h = 0, min = 0) => new Date(2027, 0, d, h, min).getTime()
const ids = (list: { id: string }[]) => list.map((i) => i.id)

describe('Einträge eines Tages als Liste', () => {
  it('stellt Ganztägiges zuoberst, danach nach Uhrzeit', () => {
    const list = itemsOnDay(
      [
        item({ id: 'spaet', startMs: at(12, 16), endMs: at(12, 17) }),
        item({ id: 'ganz', startMs: at(12), endMs: at(13), isAllDay: true }),
        item({ id: 'frueh', type: 'task', startMs: at(12, 8), endMs: at(12, 8, 15) }),
      ],
      at(12),
    )

    expect(ids(list)).toEqual(['ganz', 'frueh', 'spaet'])
  })

  it('zeigt Mehrtägiges an jedem seiner Tage, aber nicht am Tag danach', () => {
    const ski = item({ id: 'ski', startMs: at(16), endMs: at(18), isAllDay: true })

    expect(ids(itemsOnDay([ski], at(16)))).toEqual(['ski'])
    expect(ids(itemsOnDay([ski], at(17)))).toEqual(['ski'])
    expect(ids(itemsOnDay([ski], at(18)))).toEqual([])
  })

  it('zeigt einen Termin über Mitternacht nur an seinem ersten Tag', () => {
    const night = item({ id: 'n', startMs: at(12, 22), endMs: at(13, 2) })

    expect(ids(itemsOnDay([night], at(12)))).toEqual(['n'])
    expect(ids(itemsOnDay([night], at(13)))).toEqual([])
  })

  it('lässt Ungeplantes und andere Tage weg', () => {
    const list = itemsOnDay(
      [
        item({ id: 'ungeplant', type: 'task', startMs: null, endMs: null }),
        item({ id: 'morgen', startMs: at(13, 9), endMs: at(13, 10) }),
      ],
      at(12),
    )

    expect(list).toEqual([])
  })

  it('zählt Termine und offene Aufgaben', () => {
    const list = [
      item({ startMs: at(12, 9), endMs: at(12, 10) }),
      item({ startMs: at(12, 14), endMs: at(12, 15) }),
      item({ type: 'task', startMs: at(12, 8), endMs: at(12, 8) }),
      item({ type: 'task', isCompleted: true, startMs: at(12, 8), endMs: at(12, 8) }),
    ]

    expect(countDay(list)).toEqual({ events: 2, openTasks: 1 })
  })
})
