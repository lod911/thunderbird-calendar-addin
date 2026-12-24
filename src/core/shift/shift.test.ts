import { describe, expect, it } from 'vitest'
import { t } from '../../../tests/support/texts'
import { SHIFT_KEYS, shiftDay, shiftLabel } from './shift'

const at = (day: number, hour = 0, minute = 0) => new Date(2027, 0, day, hour, minute).getTime()
// Dienstag, 12. Januar 2027
const NOW = at(12, 9, 40)

describe('Verschiebe-Knöpfe (E20)', () => {
  it('kennt drei Knöpfe', () => {
    expect(SHIFT_KEYS).toEqual(['next', 'three', 'week'])
  })

  it('rechnet ab dem Tag des Eintrags, nicht ab heute', () => {
    // Der Eintrag liegt am Donnerstag, 14. Januar
    expect(shiftDay('next', at(14, 10), NOW)).toBe(at(15))
    expect(shiftDay('three', at(14, 10), NOW)).toBe(at(17))
  })

  it('führt mit «Nächste Woche» auf den Montag der Woche nach dem Eintrag', () => {
    expect(shiftDay('week', at(14, 10), NOW)).toBe(at(18))
    expect(shiftDay('week', at(18), NOW)).toBe(at(25))
    expect(shiftDay('week', at(17, 23), NOW)).toBe(at(18))
  })

  it('rechnet ab heute, wenn der Eintrag keinen Tag hat oder überfällig ist', () => {
    expect(shiftDay('next', null, NOW)).toBe(at(13))
    expect(shiftDay('three', at(4, 8), NOW)).toBe(at(15))
    expect(shiftDay('week', at(4, 8), NOW)).toBe(at(18))
    // Heute selbst ist nicht überfällig
    expect(shiftDay('next', at(12, 7), NOW)).toBe(at(13))
  })

  it('beschriftet die Knöpfe ohne Datum, wahlweise mit der Uhrzeit', () => {
    expect(SHIFT_KEYS.map((key) => shiftLabel(key, null, t))).toEqual([
      'Nächster Tag',
      'In 3 Tagen',
      'Nächste Woche',
    ])
    expect(shiftLabel('next', 480, t)).toBe('Nächster Tag, 08:00')
  })
})
