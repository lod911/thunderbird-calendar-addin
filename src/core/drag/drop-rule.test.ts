import { describe, expect, it } from 'vitest'
import { item } from '../../../tests/support/items'
import { t } from '../../../tests/support/texts'
import {
  applyDrop,
  type DropDefaults,
  describeChange,
  dropDuration,
  dropLabel,
  lastStartMinute,
  overlapping,
  snapMinutes,
} from './drop-rule'

const at = (day: number, hour = 0, minute = 0) => new Date(2027, 0, day, hour, minute).getTime()
const defaults: DropDefaults = { eventStart: 'allDay', taskStart: 480 }

const meeting = item({ title: 'Sitzung', startMs: at(12, 9), endMs: at(12, 10, 30) })
const fair = item({ title: 'Messe', startMs: at(13), endMs: at(16), isAllDay: true })
const call = item({ type: 'task', title: 'Rückruf', startMs: at(12, 11), endMs: at(12, 11, 15) })
const loose = item({ type: 'task', title: 'Belege', startMs: null, endMs: null })

describe('Raster beim Ziehen', () => {
  it('rastet auf Viertelstunden', () => {
    expect([0, 7, 8, 22, 23, 601].map(snapMinutes)).toEqual([0, 0, 15, 15, 30, 600])
  })

  it('nimmt die Dauer des Eintrags, sonst eine Stunde beim Termin und 30 Minuten bei der Aufgabe', () => {
    expect(dropDuration(meeting)).toBe(90)
    expect(dropDuration(call)).toBe(15)
    expect(dropDuration(fair)).toBe(60)
    expect(dropDuration(loose)).toBe(30)
    expect(dropDuration({ ...call, endMs: call.startMs })).toBe(30)
  })

  it('lässt einen Eintrag höchstens so spät beginnen, dass er am selben Tag endet', () => {
    expect(lastStartMinute(60)).toBe(23 * 60)
    expect(lastStartMinute(56 * 60)).toBe(23 * 60 + 45)
  })
})

// Umstellung in der Schweiz: 28. März und 31. Oktober 2027
describe.each([
  ['Frühling', 2, 27],
  ['Herbst', 9, 30],
])('Nachttermin und Zeitumstellung im %s', (_season, month, day) => {
  const night = (from: number) => ({
    startMs: new Date(2027, month, from, 22).getTime(),
    endMs: new Date(2027, month, from + 1, 6).getTime(),
  })
  const dayMs = new Date(2027, month, day).getTime()
  const shift = item({ title: 'Nachtwache', ...night(day - 3) })

  it('behält Beginn und Ende nach der Uhr, wenn er in die Umstellungsnacht rückt', () => {
    expect(applyDrop(shift, { kind: 'day', dayMs }, defaults)).toEqual({ changes: night(day) })
    expect(applyDrop(shift, { kind: 'time', dayMs, minute: 22 * 60 }, defaults)).toEqual({
      changes: { isAllDay: false, ...night(day) },
    })
  })

  it('behält sie auch, wenn er die Umstellungsnacht verlässt', () => {
    const moved = item({ title: 'Nachtwache', ...night(day) })
    const before = new Date(2027, month, day - 3).getTime()
    expect(applyDrop(moved, { kind: 'day', dayMs: before }, defaults)).toEqual({
      changes: night(day - 3),
    })
    expect(dropDuration(moved)).toBe(8 * 60)
  })
})

describe('Termin mit Uhrzeit über mehrere Tage (V107)', () => {
  const trip = item({ title: 'Reise', startMs: at(11, 9), endMs: at(13, 17) })

  it('behält auf einer Uhrzeit seine Dauer', () => {
    expect(dropDuration(trip)).toBe(56 * 60)
    expect(applyDrop(trip, { kind: 'time', dayMs: at(18), minute: 600 }, defaults)).toEqual({
      changes: { isAllDay: false, startMs: at(18, 10), endMs: at(20, 18) },
    })
  })

  it('wird in der Zeile «ganztägig» ganztägig über gleich viele Tage', () => {
    expect(applyDrop(trip, { kind: 'allday', dayMs: at(18) }, defaults)).toEqual({
      changes: { isAllDay: true, startMs: at(18), endMs: at(21) },
    })
    expect(applyDrop(trip, { kind: 'allday', dayMs: at(19) }, defaults, 1)).toEqual({
      changes: { isAllDay: true, startMs: at(18), endMs: at(21) },
    })
  })

  it('zählt einen Tag nicht mit, an dem er um Mitternacht endet', () => {
    const night = item({ title: 'Nachtzug', startMs: at(11, 20), endMs: at(13) })
    expect(applyDrop(night, { kind: 'allday', dayMs: at(18) }, defaults)).toEqual({
      changes: { isAllDay: true, startMs: at(18), endMs: at(20) },
    })
  })

  it('behält auf einem Tag Uhrzeit und Dauer', () => {
    expect(applyDrop(trip, { kind: 'day', dayMs: at(18) }, defaults)).toEqual({
      changes: { startMs: at(18, 9), endMs: at(20, 17) },
    })
    // am zweiten Tag gegriffen
    expect(applyDrop(trip, { kind: 'day', dayMs: at(19) }, defaults, 1)).toEqual({
      changes: { startMs: at(18, 9), endMs: at(20, 17) },
    })
  })
})

describe('Loslass-Regel «Wo man loslässt, entscheidet»', () => {
  it('setzt auf einer Uhrzeit genau diese Uhrzeit und behält die Dauer', () => {
    expect(applyDrop(meeting, { kind: 'time', dayMs: at(14), minute: 615 }, defaults)).toEqual({
      changes: { isAllDay: false, startMs: at(14, 10, 15), endMs: at(14, 11, 45) },
    })
  })

  it('macht einen ganztägigen Termin auf einer Uhrzeit zu einem Termin von einer Stunde', () => {
    expect(applyDrop(fair, { kind: 'time', dayMs: at(14), minute: 480 }, defaults)).toEqual({
      changes: { isAllDay: false, startMs: at(14, 8), endMs: at(14, 9) },
    })
  })

  it('macht in der Zeile «ganztägig» ganztägig, einen Tag lang', () => {
    expect(applyDrop(meeting, { kind: 'allday', dayMs: at(14) }, defaults)).toEqual({
      changes: { isAllDay: true, startMs: at(14), endMs: at(15) },
    })
  })

  it('verschiebt Mehrtägiges um die Tage, an denen es gegriffen wurde', () => {
    // Gegriffen am zweiten Tag (14.), losgelassen auf dem 20.: Beginn am 19.
    expect(applyDrop(fair, { kind: 'allday', dayMs: at(20) }, defaults, 1)).toEqual({
      changes: { isAllDay: true, startMs: at(19), endMs: at(22) },
    })
    expect(applyDrop(fair, { kind: 'day', dayMs: at(20) }, defaults, 1)).toEqual({
      changes: { startMs: at(19), endMs: at(22) },
    })
  })

  it('behält auf einem Tag die Uhrzeit', () => {
    expect(applyDrop(meeting, { kind: 'day', dayMs: at(20) }, defaults)).toEqual({
      changes: { startMs: at(20, 9), endMs: at(20, 10, 30) },
    })
    expect(applyDrop(call, { kind: 'daycol', dayMs: at(20) }, defaults)).toEqual({
      changes: { startMs: at(20, 11), endMs: at(20, 11, 15) },
    })
  })

  it('gibt einer ungeplanten Aufgabe auf einem Tag den Standard ihrer Art', () => {
    expect(applyDrop(loose, { kind: 'day', dayMs: at(20) }, defaults)).toEqual({
      changes: { isAllDay: false, startMs: at(20, 8), endMs: at(20, 8, 30) },
    })
    expect(
      applyDrop(loose, { kind: 'day', dayMs: at(20) }, { ...defaults, taskStart: 'allDay' }),
    ).toEqual({ changes: { isAllDay: true, startMs: at(20), endMs: at(21) } })
  })

  it('fragt bei einer ungeplanten Aufgabe in einer Tagesspalte nach der Zeit', () => {
    expect(applyDrop(loose, { kind: 'daycol', dayMs: at(20) }, defaults)).toEqual({
      pick: 'day',
      dayMs: at(20),
    })
  })

  it('fragt auf der Monatsleiste nach Tag und Zeit', () => {
    expect(applyDrop(meeting, { kind: 'mini' }, defaults)).toEqual({ pick: 'months', dayMs: null })
    expect(applyDrop(meeting, { kind: 'miniday', dayMs: at(20) }, defaults)).toEqual({
      pick: 'day',
      dayMs: at(20),
    })
  })

  it('macht eine Aufgabe auf der Aufgabenliste wieder ungeplant, einen Termin nicht', () => {
    expect(applyDrop(call, { kind: 'backlog' }, defaults)).toEqual({
      changes: { isAllDay: false, startMs: null, endMs: null },
    })
    expect(applyDrop(meeting, { kind: 'backlog' }, defaults)).toBeNull()
  })

  it('ändert nichts, wenn der Eintrag schon dort liegt', () => {
    expect(applyDrop(meeting, { kind: 'day', dayMs: at(12) }, defaults)).toBeNull()
    expect(applyDrop(meeting, { kind: 'time', dayMs: at(12), minute: 540 }, defaults)).toBeNull()
    expect(applyDrop(loose, { kind: 'backlog' }, defaults)).toBeNull()
  })
})

describe('Etikett am Mauszeiger', () => {
  it('sagt vor dem Loslassen, was passiert', () => {
    expect(dropLabel(meeting, { kind: 'allday', dayMs: at(14) }, defaults, t)).toBe(' · ganztägig')
    expect(dropLabel(meeting, { kind: 'day', dayMs: at(14) }, defaults, t)).toBe(' · 09:00')
    expect(dropLabel(fair, { kind: 'day', dayMs: at(14) }, defaults, t)).toBe(' · ganztägig')
    expect(dropLabel(loose, { kind: 'day', dayMs: at(14) }, defaults, t)).toBe(' · 08:00')
    expect(dropLabel(loose, { kind: 'daycol', dayMs: at(14) }, defaults, t)).toBe(' · Zeit wählen')
    expect(dropLabel(meeting, { kind: 'mini' }, defaults, t)).toBe(' · Tag wählen')
    expect(dropLabel(meeting, { kind: 'miniday', dayMs: at(14) }, defaults, t)).toBe(
      ' · Zeit wählen',
    )
    expect(dropLabel(meeting, { kind: 'time', dayMs: at(14), minute: 600 }, defaults, t)).toBe('')
    expect(dropLabel(call, { kind: 'backlog' }, defaults, t)).toBe(' · ungeplant')
    expect(dropLabel(meeting, null, defaults, t)).toBe('')
  })
})

describe('Überschneidung am Ziel', () => {
  const others = [
    item({ id: 'a', title: 'Zahnarzt', startMs: at(14, 10), endMs: at(14, 11) }),
    item({ id: 'b', title: 'Turnen', startMs: at(14, 12), endMs: at(14, 13) }),
    item({ id: 'c', type: 'task', title: 'Aufgabe', startMs: at(14, 10), endMs: at(14, 11) }),
    item({ id: 'd', title: 'Feiertag', startMs: at(14), endMs: at(15), isAllDay: true }),
    meeting,
  ]

  it('nennt die Termine, die in der Zeit liegen; Aufgaben und Ganztägiges zählen nicht', () => {
    expect(
      overlapping(others, meeting, at(14, 10, 30), at(14, 12, 30)).map((i) => i.title),
    ).toEqual(['Zahnarzt', 'Turnen'])
    expect(overlapping(others, meeting, at(14, 11), at(14, 12))).toEqual([])
  })

  it('zählt nicht, was als «frei» markiert oder abgesagt ist (V151)', () => {
    const free = item({ title: 'Frei', startMs: at(14, 10), endMs: at(14, 11), isFree: true })
    const cancelled = item({
      title: 'Abgesagt',
      startMs: at(14, 10),
      endMs: at(14, 11),
      isCancelled: true,
    })

    expect(overlapping([free, cancelled], meeting, at(14, 10), at(14, 11))).toEqual([])
  })

  it('zählt den gezogenen Eintrag selbst nicht', () => {
    expect(overlapping(others, meeting, at(12, 9), at(12, 10))).toEqual([])
  })
})

describe('Meldung nach dem Loslassen', () => {
  it('nennt den neuen Ort', () => {
    expect(describeChange(meeting, { startMs: at(20, 9), endMs: at(20, 10, 30) }, t)).toBe(
      'Verschoben auf Mi. 20. Januar, 09:00–10:30',
    )
    expect(
      describeChange(loose, { isAllDay: false, startMs: at(20, 8), endMs: at(20, 8, 30) }, t),
    ).toBe('Geplant auf Mi. 20. Januar, 08:00')
    expect(describeChange(call, { isAllDay: false, startMs: null, endMs: null }, t)).toBe(
      'Wieder ungeplant: Rückruf',
    )
  })
})
