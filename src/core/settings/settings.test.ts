import { describe, expect, it } from 'vitest'
import { AREAS, DEFAULT_SETTINGS, parseSettings } from './settings'

describe('Einstellungen', () => {
  it('führt die Bereiche in der Reihenfolge Planen, Zeit finden, Heute', () => {
    expect(AREAS).toEqual(['plan', 'findTime', 'today'])
  })

  it('startet ohne gespeicherte Werte im Bereich Planen mit der Ansicht Woche', () => {
    expect(parseSettings(undefined)).toEqual({ startArea: 'plan', startView: 'week' })
    expect(DEFAULT_SETTINGS).toEqual({ startArea: 'plan', startView: 'week' })
  })

  it('übernimmt Startbereich und Startansicht getrennt', () => {
    expect(parseSettings({ startArea: 'today' })).toEqual({ startArea: 'today', startView: 'week' })
    expect(parseSettings({ startView: 'month' })).toEqual({ startArea: 'plan', startView: 'month' })
  })

  it('ersetzt unbekannte Werte durch den Standard', () => {
    expect(parseSettings({ startArea: 'mail', startView: 7 })).toEqual(DEFAULT_SETTINGS)
    expect(parseSettings('kaputt')).toEqual(DEFAULT_SETTINGS)
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS)
  })
})
