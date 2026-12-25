import { describe, expect, it } from 'vitest'
import { t } from '../../../tests/support/texts'
import { hasFailed, NOT_TAKEN_OVER, parseTakeoverState, takeoverProblem } from './state'

describe('Stand der Übernahme', () => {
  it('liest, was das Experiment meldet', () => {
    expect(parseTakeoverState({ isTakenOver: true, missing: [], total: 15 })).toEqual({
      isTakenOver: true,
      missing: [],
      total: 15,
    })
    expect(
      parseTakeoverState({ isTakenOver: false, missing: ['tab:tasks', 7, '#tasksButton'] }),
    ).toEqual({ isTakenOver: false, missing: ['tab:tasks', '#tasksButton'], total: 0 })
  })

  it.each([[null], ['ja'], [{}], [{ isTakenOver: 'ja' }]])(
    'gilt bei %j als nicht übernommen',
    (value) => {
      expect(parseTakeoverState(value)).toEqual(NOT_TAKEN_OVER)
    },
  )

  it('ist gescheitert, wenn nicht übernommen ist und Stellen fehlen', () => {
    expect(hasFailed({ isTakenOver: false, missing: ['tab:tasks'], total: 15 })).toBe(true)
    expect(hasFailed({ isTakenOver: false, missing: [], total: 15 })).toBe(false)
    expect(hasFailed({ isTakenOver: true, missing: [], total: 15 })).toBe(false)
    expect(hasFailed(null)).toBe(false)
  })
})

describe('Hinweis bei gescheiterter Selbstprüfung (V81)', () => {
  it('nennt, wie viele Stellen fehlen', () => {
    expect(
      takeoverProblem({ isTakenOver: false, missing: ['tab:tasks', '#tasksButton'], total: 15 }, t),
    ).toBe(
      'Linus-Kalender kann Thunderbirds Kalender in dieser Version von Thunderbird nicht ersetzen (2 von 15 Stellen fehlen). Der alte Kalender bleibt sichtbar.',
    )
  })

  it('sagt es in der Einzahl', () => {
    expect(takeoverProblem({ isTakenOver: false, missing: ['tab:tasks'], total: 15 }, t)).toBe(
      'Linus-Kalender kann Thunderbirds Kalender in dieser Version von Thunderbird nicht ersetzen (1 von 15 Stellen fehlt). Der alte Kalender bleibt sichtbar.',
    )
  })

  it('lässt die Zahl weg, wenn die Prüfung gar nicht lief', () => {
    expect(
      takeoverProblem({ isTakenOver: false, missing: ['kein Hauptfenster'], total: 0 }, t),
    ).toBe(
      'Linus-Kalender kann Thunderbirds Kalender in dieser Version von Thunderbird nicht ersetzen. Der alte Kalender bleibt sichtbar.',
    )
  })

  it('schweigt, solange nichts gescheitert ist', () => {
    expect(takeoverProblem({ isTakenOver: true, missing: [], total: 15 }, t)).toBeNull()
    expect(takeoverProblem(NOT_TAKEN_OVER, t)).toBeNull()
    expect(takeoverProblem(null, t)).toBeNull()
  })
})
