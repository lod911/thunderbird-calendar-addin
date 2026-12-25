import { describe, expect, it } from 'vitest'
import { t } from '../../../tests/support/texts'
import {
  describeRule,
  monthlyChoices,
  presetOf,
  type RepeatRule,
  rule,
  ruleOfPreset,
  sameRule,
  tidyRule,
} from './repeat-rule'

const at = (d: number, h = 0, month = 0) => new Date(2027, month, d, h).getTime()
/** Dienstag, 12. Januar 2027: der zweite Dienstag des Monats */
const START = at(12, 9)
const text = (fields: Partial<RepeatRule>, startMs = START) =>
  describeRule(rule(fields), startMs, t)

describe('Eigene Wiederholung in Worten (K8.5)', () => {
  it('nennt «Keine» ohne Regel', () => {
    expect(describeRule(null, START, t)).toBe('Keine')
  })

  it('nennt den Takt, mit «alle n» ab zwei', () => {
    expect(text({ frequency: 'daily' })).toBe('Täglich')
    expect(text({ frequency: 'daily', interval: 3 })).toBe('Alle 3 Tage')
    expect(text({ frequency: 'weekly' })).toBe('Wöchentlich')
    expect(text({ frequency: 'weekly', interval: 2 })).toBe('Alle 2 Wochen')
    expect(text({ frequency: 'monthly', interval: 6 })).toBe('Alle 6 Monate am 12.')
    expect(text({ frequency: 'yearly', interval: 2 })).toBe('Alle 2 Jahre am 12. Januar')
  })

  it('nennt die Wochentage in der Reihenfolge der Woche, wenn es mehrere sind', () => {
    expect(text({ frequency: 'weekly', weekdays: [4, 2, 1] })).toBe('Wöchentlich am Mo, Di und Do')
    expect(text({ frequency: 'weekly', weekdays: [0, 2] })).toBe('Wöchentlich am Di und So')
    // Nur der Wochentag des Beginns: Das sagt der Takt schon
    expect(text({ frequency: 'weekly', weekdays: [2] })).toBe('Wöchentlich')
  })

  it('nennt bei Monat und Jahr den Tag oder den n-ten Wochentag', () => {
    expect(text({ frequency: 'monthly' })).toBe('Monatlich am 12.')
    expect(text({ frequency: 'monthly', weekdayPosition: 2 })).toBe('Monatlich am zweiten Dienstag')
    expect(text({ frequency: 'monthly', weekdayPosition: -1 }, at(26, 9))).toBe(
      'Monatlich am letzten Dienstag',
    )
    expect(text({ frequency: 'yearly' })).toBe('Jährlich am 12. Januar')
    expect(text({ frequency: 'yearly', weekdayPosition: 2 })).toBe(
      'Jährlich am zweiten Dienstag im Januar',
    )
  })

  it('hängt das Ende an: bis zu einem Tag oder nach einer Anzahl', () => {
    expect(text({ frequency: 'weekly', end: { kind: 'until', untilMs: at(30, 0, 5) } })).toBe(
      'Wöchentlich, bis Mi. 30. Juni 2027',
    )
    expect(text({ frequency: 'daily', end: { kind: 'count', count: 10 } })).toBe('Täglich, 10 Mal')
  })
})

describe('Vorgaben und eigene Regeln', () => {
  it('macht aus jeder Vorgabe eine Regel', () => {
    expect(ruleOfPreset('none', null)).toBeNull()
    expect(ruleOfPreset('custom', null)).toBeNull()
    expect(ruleOfPreset('weekly', null)).toEqual(rule({ frequency: 'weekly' }))
    expect(ruleOfPreset('biweekly', at(30))).toEqual(
      rule({ frequency: 'weekly', interval: 2, end: { kind: 'until', untilMs: at(30) } }),
    )
  })

  it('erkennt in einer Regel die Vorgabe wieder, sonst heisst sie «eigene Regel»', () => {
    expect(presetOf(null, START)).toBe('none')
    expect(presetOf(rule({ frequency: 'daily' }), START)).toBe('daily')
    expect(presetOf(rule({ frequency: 'weekly', interval: 2 }), START)).toBe('biweekly')
    expect(presetOf(rule({ frequency: 'weekly', weekdays: [2] }), START)).toBe('weekly')
    expect(presetOf(rule({ frequency: 'monthly' }), START)).toBe('monthly')
    expect(presetOf(rule({ frequency: 'yearly' }), START)).toBe('yearly')

    expect(presetOf(rule({ frequency: 'daily', interval: 3 }), START)).toBe('custom')
    expect(presetOf(rule({ frequency: 'weekly', weekdays: [1, 2] }), START)).toBe('custom')
    expect(presetOf(rule({ frequency: 'monthly', weekdayPosition: 2 }), START)).toBe('custom')
    expect(presetOf(rule({ frequency: 'daily', end: { kind: 'count', count: 5 } }), START)).toBe(
      'custom',
    )
  })
})

describe('Was zum Beginn passt', () => {
  it('bietet für den Monat den Tag und den n-ten Wochentag an', () => {
    expect(monthlyChoices(START)).toEqual([null, 2])
    // Dienstag, 26. Januar: der vierte und zugleich der letzte Dienstag
    expect(monthlyChoices(at(26, 9))).toEqual([null, 4, -1])
    // Sonntag, 31. Januar: der fünfte Sonntag kommt nicht jeden Monat vor, nur «letzter»
    expect(monthlyChoices(at(31, 9))).toEqual([null, -1])
  })

  it('räumt eine Regel auf: Takt und Anzahl in Grenzen, Wochentage geordnet und mit dem Beginn', () => {
    const tidy = tidyRule(
      rule({
        frequency: 'weekly',
        interval: 0,
        weekdays: [4, 4, 1],
        end: { kind: 'count', count: 5000 },
      }),
      START,
    )

    expect(tidy).toEqual(
      rule({
        frequency: 'weekly',
        interval: 1,
        weekdays: [1, 2, 4],
        end: { kind: 'count', count: 999 },
      }),
    )
  })

  it('lässt nur den Wochentag des Beginns weg und Wochentage bei anderem Takt', () => {
    expect(tidyRule(rule({ frequency: 'weekly', weekdays: [2] }), START).weekdays).toEqual([])
    expect(tidyRule(rule({ frequency: 'daily', weekdays: [1, 3] }), START).weekdays).toEqual([])
  })

  it('nimmt den n-ten Wochentag vom Beginn; passt keiner, gilt der Tag des Monats', () => {
    expect(
      tidyRule(rule({ frequency: 'monthly', weekdayPosition: 3 }), START).weekdayPosition,
    ).toBe(2)
    expect(
      tidyRule(rule({ frequency: 'monthly', weekdayPosition: -1 }), START).weekdayPosition,
    ).toBeNull()
    expect(
      tidyRule(rule({ frequency: 'weekly', weekdayPosition: 2 }), START).weekdayPosition,
    ).toBeNull()
  })

  it('legt «bis» nie vor den Beginn', () => {
    const tidy = tidyRule(rule({ end: { kind: 'until', untilMs: at(3) } }), START)

    expect(tidy.end).toEqual({ kind: 'until', untilMs: at(12) })
  })

  it('vergleicht zwei Regeln nach ihrem Inhalt', () => {
    expect(sameRule(null, null)).toBe(true)
    expect(sameRule(rule({ weekdays: [1, 2] }), rule({ weekdays: [1, 2] }))).toBe(true)
    expect(sameRule(rule({ weekdays: [1, 2] }), rule({ weekdays: [1] }))).toBe(false)
    expect(sameRule(rule({}), null)).toBe(false)
    expect(
      sameRule(
        rule({ end: { kind: 'count', count: 3 } }),
        rule({ end: { kind: 'count', count: 4 } }),
      ),
    ).toBe(false)
  })
})
