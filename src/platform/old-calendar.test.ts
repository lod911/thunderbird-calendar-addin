import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openSetup } from './old-calendar'

const api = {
  oldCalendar: {
    openSetup: vi.fn(async (..._args: unknown[]) => undefined),
    refreshCalendars: vi.fn(async () => 0),
  },
  i18n: { getMessage: (key: string) => `«${key}»` },
}

beforeEach(() => vi.stubGlobal('messenger', api))
afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('Thunderbirds Fenster zum Einrichten öffnen (V177)', () => {
  it('reicht «Neuer Kalender» ohne Kalender weiter', async () => {
    await openSetup({ id: 'new' })

    expect(api.oldCalendar.openSetup).toHaveBeenCalledExactlyOnceWith('new', null)
  })

  it('nennt für Eigenschaften und Entfernen den Kalender', async () => {
    await openSetup({ id: 'properties', calendarId: 'work' })
    await openSetup({ id: 'remove', calendarId: 'home' })

    expect(api.oldCalendar.openSetup.mock.calls).toEqual([
      ['properties', 'work'],
      ['remove', 'home'],
    ])
  })

  it('gleicht alle Kalender ab und nennt, wie viele Thunderbird abgleicht (V193)', async () => {
    api.oldCalendar.refreshCalendars.mockResolvedValueOnce(3)

    expect(await openSetup({ id: 'refresh' })).toBe(3)
    expect(await openSetup({ id: 'new' })).toBeNull()
    expect(api.oldCalendar.openSetup).toHaveBeenCalledExactlyOnceWith('new', null)
  })

  it('sagt in Worten, wenn Thunderbird offline arbeitet', async () => {
    api.oldCalendar.refreshCalendars.mockRejectedValueOnce(new Error('offline'))

    await expect(openSetup({ id: 'refresh' })).rejects.toThrow('«setupOffline»')
  })

  it('sagt in Worten, wenn es den Kalender nicht mehr gibt', async () => {
    api.oldCalendar.openSetup.mockRejectedValueOnce(new Error('calendar-not-found'))

    await expect(openSetup({ id: 'properties', calendarId: 'weg' })).rejects.toThrow(
      '«errorCalendarNotFound»',
    )
  })

  it('reicht jeden anderen Grund weiter, wie Thunderbird ihn nennt', async () => {
    api.oldCalendar.openSetup.mockRejectedValueOnce(
      new Error('window.openDialog is not a function'),
    )

    await expect(openSetup({ id: 'new' })).rejects.toThrow('window.openDialog is not a function')
  })
})
