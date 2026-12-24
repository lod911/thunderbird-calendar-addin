import { describe, expect, it } from 'vitest'
import { item } from '../../../tests/support/items'
import { busyIntervals, freeGaps } from './gaps'

const at = (day: number, hour = 0, minute = 0) => new Date(2027, 0, day, hour, minute).getTime()
const event = (from: [number, number], to: [number, number], day = 12) =>
  item({ startMs: at(day, ...from), endMs: at(day, ...to) })
const task = (from: [number, number], to: [number, number]) =>
  item({ type: 'task', startMs: at(12, ...from), endMs: at(12, ...to) })
const window = { fromMinute: 8 * 60, toMinute: 17 * 60, minMinutes: 30 }

describe('Besetzte Zeit eines Tages', () => {
  it('fasst sich überschneidende Termine zusammen', () => {
    expect(
      busyIntervals(
        [event([9, 0], [10, 0]), event([9, 30], [11, 0]), event([13, 0], [14, 0])],
        at(12),
      ),
    ).toEqual([
      [540, 660],
      [780, 840],
    ])
  })

  it('zählt Aufgaben, Ganztägiges und andere Tage nicht', () => {
    const allDay = item({ startMs: at(12), endMs: at(13), isAllDay: true })

    expect(
      busyIntervals([task([9, 0], [10, 0]), allDay, event([9, 0], [10, 0], 13)], at(12)),
    ).toEqual([])
  })

  it('zählt nicht, was als «frei» markiert, abgesagt oder vom User abgesagt ist (V151)', () => {
    const free = item({ startMs: at(12, 9), endMs: at(12, 10), isFree: true })
    const cancelled = item({ startMs: at(12, 11), endMs: at(12, 12), isCancelled: true })
    const declined = item({
      startMs: at(12, 13),
      endMs: at(12, 14),
      isInvitation: true,
      ownStatus: 'declined',
    })
    const tentative = item({
      startMs: at(12, 15),
      endMs: at(12, 16),
      isInvitation: true,
      ownStatus: 'tentative',
    })

    expect(busyIntervals([free, cancelled, declined, tentative], at(12))).toEqual([[900, 960]])
  })

  it('schneidet Termine über Mitternacht am Tag ab', () => {
    const late = item({ startMs: at(11, 22), endMs: at(12, 1) })

    expect(busyIntervals([late], at(12))).toEqual([[0, 60]])
    expect(busyIntervals([late], at(11))).toEqual([[1320, 1440]])
  })
})

describe('Freie Zeit eines Tages', () => {
  it('ist ohne Termine das ganze Fenster', () => {
    expect(freeGaps([], at(12), window)).toEqual([
      { startMinute: 480, endMinute: 1020, labelMinute: 480 },
    ])
  })

  it('liegt zwischen den Terminen und um sie herum', () => {
    expect(
      freeGaps([event([10, 0], [11, 0]), event([14, 0], [15, 30])], at(12), window).map((gap) => [
        gap.startMinute,
        gap.endMinute,
      ]),
    ).toEqual([
      [480, 600],
      [660, 840],
      [930, 1020],
    ])
  })

  it('lässt Lücken weg, in die die Dauer nicht passt', () => {
    const gaps = freeGaps([event([8, 15], [12, 0]), event([12, 20], [16, 45])], at(12), window)

    expect(gaps).toEqual([])
    expect(
      freeGaps([event([8, 15], [12, 0])], at(12), { ...window, minMinutes: 15 }).map(
        (gap) => gap.startMinute,
      ),
    ).toEqual([480, 720])
  })

  it('rückt die Beschriftung hinter eine Aufgabe, die den Anfang der Lücke verdeckt (E19)', () => {
    const [gap] = freeGaps([task([8, 0], [9, 0])], at(12), window)

    expect(gap).toEqual({ startMinute: 480, endMinute: 1020, labelMinute: 540 })
  })

  it('lässt die Beschriftung am Anfang, wenn die Aufgabe erst später beginnt', () => {
    const [gap] = freeGaps([task([9, 0], [10, 0])], at(12), window)

    expect(gap?.labelMinute).toBe(480)
  })

  it('beschriftet nicht, wenn Aufgaben die ganze Lücke verdecken', () => {
    const [gap] = freeGaps(
      [event([9, 0], [17, 0]), task([8, 0], [8, 40]), task([8, 40], [9, 0])],
      at(12),
      window,
    )

    expect(gap).toEqual({ startMinute: 480, endMinute: 540, labelMinute: null })
  })
})
