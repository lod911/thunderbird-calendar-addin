import { describe, expect, it } from 'vitest'
import { item } from '../../../tests/support/items'
import { t } from '../../../tests/support/texts'
import type { DropDefaults } from '../drag/drop-rule'
import {
  applyPick,
  pickHint,
  pickMinute,
  pickNavigate,
  pickRange,
  pickSubject,
  pickTitle,
} from './pick'

const at = (month: number, day: number, hour = 0, minute = 0) =>
  new Date(2027, month, day, hour, minute).getTime()
const defaults: DropDefaults = { eventStart: 'allDay', taskStart: 480 }
const window = { fromMinute: 480, toMinute: 1020 }

const meeting = item({ title: 'Sitzung', startMs: at(0, 12, 9), endMs: at(0, 12, 10) })
const loose = item({ type: 'task', title: 'Belege', startMs: null, endMs: null })

describe('Overlay «Wann?»: Blättern und Titel', () => {
  it('blättert im Tag um einen Tag, in der Woche um sieben, in den Monaten um einen Monat', () => {
    expect(pickNavigate('day', at(0, 12), 1)).toBe(at(0, 13))
    expect(pickNavigate('week', at(0, 12), -1)).toBe(at(0, 5))
    expect(pickNavigate('month', at(0, 12), 1)).toBe(at(1, 1))
    expect(pickNavigate('months', at(0, 12), -1)).toBe(new Date(2026, 11, 1).getTime())
  })

  it('nennt im Titel, was zu sehen ist', () => {
    expect(pickTitle('day', at(0, 12))).toBe('Di. 12. Januar 2027')
    expect(pickTitle('week', at(0, 12))).toBe('11. – 17. Januar 2027 · KW 2')
    expect(pickTitle('month', at(0, 12))).toBe('Januar 2027')
    expect(pickTitle('months', at(0, 12))).toBe('Januar – März 2027')
    expect(pickTitle('months', at(10, 5))).toBe('November – Januar 2028')
  })

  it('kennt den Zeitraum, den jede Ansicht zeigt', () => {
    expect(pickRange('day', at(0, 12, 9))).toEqual({ startMs: at(0, 12), endMs: at(0, 13) })
    expect(pickRange('week', at(0, 12))).toEqual({ startMs: at(0, 11), endMs: at(0, 18) })
    expect(pickRange('month', at(0, 12))).toEqual({
      startMs: new Date(2026, 11, 28).getTime(),
      endMs: at(1, 1),
    })
    expect(pickRange('months', at(0, 12))).toEqual({ startMs: at(0, 1), endMs: at(3, 1) })
  })
})

describe('Overlay «Wann?»: Worum es geht', () => {
  it('nennt Art, Titel und Dauer', () => {
    expect(pickSubject(meeting, 'start', t)).toBe('Termin «Sitzung» · 1 h')
    expect(pickSubject(loose, 'start', t)).toBe('Aufgabe «Belege» · 30 Min')
    expect(pickSubject({ ...meeting, title: '' }, 'start', t)).toBe('Termin · 1 h')
  })

  it('lässt die Dauer weg, wenn das Ende eines ganztägigen Termins gewählt wird', () => {
    expect(pickSubject(meeting, 'end', t)).toBe('Termin «Sitzung»')
  })
})

describe('Overlay «Wann?»: Hinweise', () => {
  it('führt nach dem Ziehen in zwei Schritten', () => {
    expect(pickHint({ view: 'months', mode: 'move', isStepped: true, ...window }, t)).toBe(
      'Schritt 1 von 2: Klick auf den Tag. Je dunkler, desto mehr Termine. Danach wählst du die Uhrzeit.',
    )
    expect(pickHint({ view: 'month', mode: 'move', isStepped: true, ...window }, t)).toBe(
      'Schritt 1 von 2: Klick auf den Tag. Danach wählst du die Uhrzeit.',
    )
    expect(pickHint({ view: 'day', mode: 'move', isStepped: true, ...window }, t)).toBe(
      'Schritt 2 von 2: Grün ist frei (08:00 bis 17:00). Klick auf eine Uhrzeit setzt den Eintrag dorthin.',
    )
    expect(pickHint({ view: 'day', mode: 'move', isStepped: false, ...window }, t)).toBe(
      'Grün ist frei (08:00 bis 17:00). Klick auf eine Uhrzeit setzt den Eintrag dorthin.',
    )
  })

  it('erklärt die Wahl des Datums im seitlichen Feld', () => {
    expect(pickHint({ view: 'week', mode: 'choose', isStepped: false, ...window }, t)).toBe(
      'Grün ist frei (08:00 bis 17:00). Klick auf eine Uhrzeit wählt Tag und Zeit, ' +
        'Klick auf den Tag oder in die Zeile «ganztägig» nur den Tag.',
    )
    expect(pickHint({ view: 'months', mode: 'choose', isStepped: false, ...window }, t)).toBe(
      'Klick auf einen Tag wählt das Datum. Je dunkler, desto mehr Termine. ' +
        'Für die Uhrzeit auf «Woche» oder «Tag» wechseln.',
    )
    expect(pickHint({ view: 'month', mode: 'end', isStepped: false, ...window }, t)).toBe(
      'Klick auf den letzten Tag des Termins.',
    )
  })
})

describe('Overlay «Wann?»: Wahl', () => {
  it('rastet die Uhrzeit unter dem Zeiger auf halbe Stunden', () => {
    expect(pickMinute(9 * 60 + 29, 60)).toBe(540)
    expect(pickMinute(9 * 60 + 31, 60)).toBe(570)
    expect(pickMinute(-20, 60)).toBe(0)
    expect(pickMinute(23 * 60 + 50, 60)).toBe(23 * 60)
  })

  it('setzt eine Uhrzeit, einen Tag oder ganztägig wie beim Ziehen', () => {
    expect(applyPick(meeting, { kind: 'time', dayMs: at(0, 20), minute: 840 }, defaults)).toEqual({
      isAllDay: false,
      startMs: at(0, 20, 14),
      endMs: at(0, 20, 15),
    })
    expect(applyPick(meeting, { kind: 'day', dayMs: at(0, 20) }, defaults)).toEqual({
      startMs: at(0, 20, 9),
      endMs: at(0, 20, 10),
    })
    expect(applyPick(meeting, { kind: 'allday', dayMs: at(0, 20) }, defaults)).toEqual({
      isAllDay: true,
      startMs: at(0, 20),
      endMs: at(0, 21),
    })
  })

  it('setzt mit «Standardzeit» den Beginn aus den Einstellungen', () => {
    expect(applyPick(loose, { kind: 'standard', dayMs: at(0, 20) }, defaults)).toEqual({
      isAllDay: false,
      startMs: at(0, 20, 8),
      endMs: at(0, 20, 8, 30),
    })
  })

  it('ändert nichts, wenn der Eintrag schon dort liegt', () => {
    expect(applyPick(meeting, { kind: 'day', dayMs: at(0, 12) }, defaults)).toBeNull()
  })
})
