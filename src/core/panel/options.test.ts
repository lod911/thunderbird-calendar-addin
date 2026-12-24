import { describe, expect, it } from 'vitest'
import { calendar } from '../../../tests/support/items'
import { t } from '../../../tests/support/texts'
import {
  calendarLabel,
  estimateChoices,
  reminderChoices,
  reminderLabel,
  repeatChoices,
  repeatLabel,
} from './options'

describe('Auswahllisten im seitlichen Feld', () => {
  it('nennt den Kalender mit seiner Art', () => {
    expect(calendarLabel(calendar({ name: 'Arbeit', type: 'storage' }), t)).toBe('Arbeit (lokal)')
    expect(calendarLabel(calendar({ name: 'Firma', type: 'caldav' }), t)).toBe('Firma (CalDAV)')
    expect(calendarLabel(calendar({ name: 'Feiertage', type: 'ics' }), t)).toBe('Feiertage (ICS)')
    expect(calendarLabel(calendar({ name: 'Fremd', type: 'xyz' }), t)).toBe('Fremd (xyz)')
  })

  it('bietet die üblichen Vorläufe und den, der am Eintrag steht', () => {
    expect(reminderChoices(null)).toEqual([0, 5, 15, 30, 60, 1440])
    expect(reminderChoices(10)).toEqual([0, 5, 10, 15, 30, 60, 1440])
    expect(reminderChoices(15)).toEqual([0, 5, 15, 30, 60, 1440])
  })

  it('beschriftet die Vorläufe', () => {
    expect([0, 5, 60, 120, 1440, 2880, 90].map((minutes) => reminderLabel(minutes, t))).toEqual([
      'Zur gesetzten Zeit',
      '5 Minuten vorher',
      '1 Stunde vorher',
      '2 Stunden vorher',
      '1 Tag vorher',
      '2 Tage vorher',
      '90 Minuten vorher',
    ])
    expect(reminderLabel(-15, t)).toBe('15 Minuten danach')
  })

  it('bietet die üblichen Dauern und die, die die Aufgabe hat', () => {
    expect(estimateChoices(30)).toEqual([15, 30, 45, 60, 90, 120])
    expect(estimateChoices(20)).toEqual([15, 20, 30, 45, 60, 90, 120])
  })

  it('bietet «Eigene Regel» nur, wenn der Eintrag eine hat', () => {
    expect(repeatChoices('none')).toEqual([
      'none',
      'daily',
      'weekly',
      'biweekly',
      'monthly',
      'yearly',
    ])
    expect(repeatChoices('custom').at(-1)).toBe('custom')
    expect(repeatChoices('custom').map((repeat) => repeatLabel(repeat, t))).toEqual([
      'Keine',
      'Täglich',
      'Wöchentlich',
      'Alle 2 Wochen',
      'Monatlich',
      'Jährlich',
      'Eigene Regel',
    ])
  })
})
