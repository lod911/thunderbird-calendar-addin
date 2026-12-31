import { describe, expect, it } from 'vitest'
import { item } from '../../../tests/support/items'
import { t } from '../../../tests/support/texts'
import type { DropDefaults } from '../drag/drop-rule'
import {
  applyPick,
  pickMinute,
  pickNavigate,
  pickPosition,
  pickRange,
  pickScroll,
  pickSubject,
  pickTitle,
} from './pick'

const at = (month: number, day: number, hour = 0, minute = 0) =>
  new Date(2027, month, day, hour, minute).getTime()
const defaults: DropDefaults = { eventStart: 'allDay', taskStart: 480 }

const meeting = item({ title: 'Sitzung', startMs: at(0, 12, 9), endMs: at(0, 12, 10) })
const loose = item({ type: 'task', title: 'Belege', startMs: null, endMs: null })

describe('Overlay «Wann?»: Blättern und Titel', () => {
  /** Die Woche ab `firstDayMs`, um `days` Tage gewandert */
  const wandered = (dayMs: number, days: number) => {
    let position = pickPosition(dayMs)
    for (let step = 0; step < Math.abs(days); step++) {
      position = pickScroll('week', position, Math.sign(days))
    }
    return position
  }

  it('stellt beim Öffnen den Montag nach vorn und merkt sich den Tag', () => {
    expect(pickPosition(at(0, 12, 9))).toEqual({ dayMs: at(0, 12), firstDayMs: at(0, 11) })
  })

  it('blättert im Tag um einen Tag, in der Woche um sieben, in den Monaten um einen Monat', () => {
    const position = pickPosition(at(0, 12))

    expect(pickNavigate('day', position, 1)).toEqual(pickPosition(at(0, 13)))
    expect(pickNavigate('week', position, -1)).toEqual(pickPosition(at(0, 5)))
    expect(pickNavigate('month', position, 1)).toEqual(pickPosition(at(1, 1)))
    expect(pickNavigate('months', position, -1)).toEqual(
      pickPosition(new Date(2026, 11, 1).getTime()),
    )
  })

  it('wandert mit dem Mausrad in der Woche um einen Tag; der gemerkte Tag wandert mit', () => {
    const position = pickPosition(at(0, 12))

    expect(pickScroll('week', position, 1)).toEqual({ dayMs: at(0, 13), firstDayMs: at(0, 12) })
    expect(pickScroll('week', position, -1)).toEqual({ dayMs: at(0, 11), firstDayMs: at(0, 10) })
  })

  it('blättert mit dem Mausrad in den anderen Ansichten wie mit den Knöpfen', () => {
    const position = pickPosition(at(0, 12))

    for (const view of ['day', 'month', 'months'] as const) {
      expect(pickScroll(view, position, 1)).toEqual(pickNavigate(view, position, 1))
    }
  })

  it('stellt mit «Zurück» und «Weiter» wieder den Montag nach vorn', () => {
    const position = wandered(at(0, 12), 2)

    expect(pickNavigate('week', position, 1).firstDayMs).toBe(at(0, 18))
    expect(pickNavigate('week', position, -1).firstDayMs).toBe(at(0, 11))
  })

  it('wandert über die Zeitumstellung und bleibt auf Mitternacht', () => {
    // Umstellung am 28. März und am 31. Oktober 2027
    expect(wandered(at(2, 24), 9)).toEqual({ dayMs: at(3, 2), firstDayMs: at(2, 31) })
    expect(wandered(at(10, 3), -4)).toEqual({ dayMs: at(9, 30), firstDayMs: at(9, 28) })
    expect(pickNavigate('week', pickPosition(at(2, 24)), 1)).toEqual(pickPosition(at(2, 31)))
  })

  it('nennt im Titel, was zu sehen ist', () => {
    const position = pickPosition(at(0, 12))

    expect(pickTitle('day', position)).toBe('Di. 12. Januar 2027')
    expect(pickTitle('week', position)).toBe('11. – 17. Januar 2027 · KW 2')
    expect(pickTitle('month', position)).toBe('Januar 2027')
    expect(pickTitle('months', position)).toBe('Januar – März 2027')
    expect(pickTitle('months', pickPosition(at(10, 5)))).toBe('November – Januar 2028')
  })

  it('nennt im Titel auch eine Woche, die nicht am Montag beginnt', () => {
    expect(pickTitle('week', wandered(at(0, 12), 1))).toBe('12. – 18. Januar 2027 · KW 2/3')
    expect(pickTitle('week', wandered(at(0, 5), -2))).toBe('2. – 8. Januar 2027 · KW 53/1')
    expect(pickTitle('week', wandered(at(0, 5), -6))).toBe(
      '29. Dezember – 4. Januar 2027 · KW 53/1',
    )
  })

  it('kennt den Zeitraum, den jede Ansicht zeigt', () => {
    const position = pickPosition(at(0, 12, 9))

    expect(pickRange('day', position)).toEqual({ startMs: at(0, 12), endMs: at(0, 13) })
    expect(pickRange('week', position)).toEqual({ startMs: at(0, 11), endMs: at(0, 18) })
    expect(pickRange('week', wandered(at(0, 12), 1))).toEqual({
      startMs: at(0, 12),
      endMs: at(0, 19),
    })
    expect(pickRange('month', position)).toEqual({
      startMs: new Date(2026, 11, 28).getTime(),
      endMs: at(1, 1),
    })
    expect(pickRange('months', position)).toEqual({ startMs: at(0, 1), endMs: at(3, 1) })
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

  it('setzt mit einem gezogenen Zeitraum Beginn und Ende', () => {
    const span = { kind: 'span', startMs: at(0, 20, 14), endMs: at(0, 20, 16, 15) } as const
    const changes = { isAllDay: false, startMs: at(0, 20, 14), endMs: at(0, 20, 16, 15) }

    expect(applyPick(meeting, span, defaults)).toEqual(changes)
    expect(applyPick(loose, span, defaults)).toEqual(changes)
    expect(
      applyPick(meeting, { kind: 'span', startMs: at(0, 12, 9), endMs: at(0, 12, 10) }, defaults),
    ).toBeNull()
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
