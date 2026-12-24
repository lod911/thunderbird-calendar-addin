import { describe, expect, it } from 'vitest'
import { item } from '../../../tests/support/items'
import { t } from '../../../tests/support/texts'
import { describeResize, resizeDays, resizeTime } from './resize-rule'

const at = (day: number, hour = 0, minute = 0) => new Date(2027, 0, day, hour, minute).getTime()

const meeting = item({ title: 'Sitzung', startMs: at(12, 9), endMs: at(12, 10) })
const call = item({ type: 'task', title: 'Rückruf', startMs: at(12, 11), endMs: at(12, 11, 15) })
const fair = item({ title: 'Messe', startMs: at(13), endMs: at(14), isAllDay: true })

describe('Dauer am unteren Rand ziehen', () => {
  it('setzt das Ende auf die Viertelstunde unter dem Zeiger', () => {
    expect(resizeTime(meeting, 10 * 60 + 40)).toEqual({ endMs: at(12, 10, 45) })
    expect(resizeTime(meeting, 9 * 60 + 31)).toEqual({ endMs: at(12, 9, 30) })
  })

  it('lässt mindestens 15 Minuten und endet spätestens um Mitternacht', () => {
    expect(resizeTime(meeting, 8 * 60)).toEqual({ endMs: at(12, 9, 15) })
    expect(resizeTime(meeting, 30 * 60)).toEqual({ endMs: at(13) })
  })

  it('ändert nichts, wenn das Ende gleich bleibt', () => {
    expect(resizeTime(meeting, 10 * 60 + 5)).toBeNull()
  })
})

describe('Dauer über Tage ziehen', () => {
  it('lässt den ganztägigen Termin bis und mit dem Tag unter dem Zeiger dauern', () => {
    expect(resizeDays(fair, at(15))).toEqual({ endMs: at(16) })
  })

  it('endet frühestens am ersten Tag', () => {
    const long = { ...fair, endMs: at(16) }
    expect(resizeDays(long, at(10))).toEqual({ endMs: at(14) })
    expect(resizeDays(fair, at(13))).toBeNull()
  })
})

describe('Meldung nach dem Ziehen der Dauer', () => {
  it('nennt die neue Zeit, bei Aufgaben mit der Dauer', () => {
    expect(describeResize(meeting, { endMs: at(12, 10, 45) }, t)).toBe(
      'Dauer geändert: Di. 12. Januar, 09:00–10:45',
    )
    expect(describeResize(call, { endMs: at(12, 11, 45) }, t)).toBe(
      'Dauer geändert: Di. 12. Januar, 11:00 · 45 Min',
    )
    expect(describeResize(fair, { endMs: at(16) }, t)).toBe(
      'Dauer geändert: Mi. 13. Januar – Fr. 15. Januar',
    )
  })
})
