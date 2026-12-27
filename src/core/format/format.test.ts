import { describe, expect, it } from 'vitest'
import { item } from '../../../tests/support/items'
import { t } from '../../../tests/support/texts'
import {
  describeWhen,
  formatDateLong,
  formatDateNumeric,
  formatDateShort,
  formatDayNumeric,
  formatDayTitleShort,
  formatDuration,
  formatMinutes,
  formatMonthTitle,
  formatMonthTitleShort,
  formatTime,
  formatWeekTitle,
  formatWeekTitleShort,
} from './format'

const at = (y: number, m: number, d: number, h = 0, min = 0) =>
  new Date(y, m - 1, d, h, min).getTime()

describe('Datum und Zeit in der Oberfläche', () => {
  it('schreibt die Zeit mit 24 Stunden', () => {
    expect(formatTime(at(2027, 1, 12, 8, 5))).toBe('08:05')
    expect(formatMinutes(17 * 60 + 30)).toBe('17:30')
    expect(formatMinutes(1440)).toBe('24:00')
  })

  it('schreibt das Datum als «Mo. 28. Dezember 2027»', () => {
    expect(formatDateLong(at(2027, 12, 28))).toBe('Di. 28. Dezember 2027')
    expect(formatDateShort(at(2027, 1, 12))).toBe('Di. 12. Januar')
  })

  it('schreibt das Datum für Tabellen in Ziffern, mit und ohne Wochentag', () => {
    expect(formatDayNumeric(at(2027, 1, 3))).toBe('03.01.2027')
    expect(formatDateNumeric(at(2027, 1, 13))).toBe('Mi. 13.01.2027')
  })

  it('schreibt die Dauer kurz', () => {
    expect([15, 60, 90, 120].map(formatDuration)).toEqual(['15 Min', '1 h', '1 h 30', '2 h'])
  })

  it('betitelt die Woche mit Kalenderwoche', () => {
    expect(formatWeekTitle(at(2027, 1, 11))).toBe('11. – 17. Januar 2027 · KW 2')
    expect(formatWeekTitle(at(2026, 12, 28))).toBe('28. Dezember – 3. Januar 2027 · KW 53')
  })

  it('nennt beide Kalenderwochen, wenn die sieben Tage nicht am Montag beginnen', () => {
    expect(formatWeekTitle(at(2027, 1, 9))).toBe('9. – 15. Januar 2027 · KW 1/2')
    expect(formatWeekTitleShort(at(2027, 1, 9))).toBe('9.–15.1.2027 · KW 1/2')
  })

  it('betitelt den Monat', () => {
    expect(formatMonthTitle(at(2027, 3, 15))).toBe('März 2027')
  })

  it('kennt für die schmale Kopfzeile eine Kurzform (V131)', () => {
    expect(formatWeekTitleShort(at(2026, 12, 21))).toBe('21.–27.12.2026 · KW 52')
    expect(formatWeekTitleShort(at(2026, 12, 28))).toBe('28.12.–3.1.2027 · KW 53')
    expect(formatMonthTitleShort(at(2026, 12, 15))).toBe('Dez. 2026')
    expect(formatMonthTitleShort(at(2027, 3, 15))).toBe('März 2027')
    expect(formatMonthTitleShort(at(2027, 9, 1))).toBe('Sept. 2027')
    expect(formatDayTitleShort(at(2026, 12, 24))).toBe('Do. 24.12.2026')
  })
})

describe('Wann ein Eintrag stattfindet', () => {
  it('nennt bei einem Termin Tag und Zeitspanne', () => {
    expect(describeWhen(item({ startMs: at(2027, 1, 12, 9), endMs: at(2027, 1, 12, 10) }), t)).toBe(
      'Di. 12. Januar, 09:00–10:00',
    )
  })

  it('nennt auf Wunsch das Jahr, bei mehreren Tagen an jedem (V158)', () => {
    const event = item({ startMs: at(2027, 1, 12, 9), endMs: at(2027, 1, 12, 10) })
    const night = item({ startMs: at(2026, 12, 31, 22), endMs: at(2027, 1, 1, 2) })
    const days = item({ startMs: at(2027, 1, 16), endMs: at(2027, 1, 19), isAllDay: true })

    expect(describeWhen(event, t, { withYear: true })).toBe('Di. 12. Januar 2027, 09:00–10:00')
    expect(describeWhen(night, t, { withYear: true })).toBe(
      'Do. 31. Dezember 2026, 22:00 – Fr. 1. Januar 2027, 02:00',
    )
    expect(describeWhen(days, t, { withYear: true })).toBe(
      'Sa. 16. Januar 2027 – Mo. 18. Januar 2027',
    )
  })

  it('nennt bei einer Aufgabe nur den Beginn', () => {
    const task = item({ type: 'task', startMs: at(2027, 1, 12, 8), endMs: at(2027, 1, 12, 8, 30) })

    expect(describeWhen(task, t)).toBe('Di. 12. Januar, 08:00')
  })

  it('nennt bei Ganztägigem den Tag oder die Tage', () => {
    const one = item({ startMs: at(2027, 1, 14), endMs: at(2027, 1, 15), isAllDay: true })
    const three = item({ startMs: at(2027, 1, 16), endMs: at(2027, 1, 19), isAllDay: true })

    expect(describeWhen(one, t)).toBe('Do. 14. Januar')
    expect(describeWhen(three, t)).toBe('Sa. 16. Januar – Mo. 18. Januar')
  })

  it('nennt bei einem Termin über Mitternacht beide Tage', () => {
    expect(describeWhen(item({ startMs: at(2027, 1, 12, 22), endMs: at(2027, 1, 13, 2) }), t)).toBe(
      'Di. 12. Januar, 22:00 – Mi. 13. Januar, 02:00',
    )
  })

  it('sagt «ungeplant» bei einer Aufgabe ohne Datum', () => {
    expect(describeWhen(item({ type: 'task', startMs: null, endMs: null }), t)).toBe('ungeplant')
  })
})
