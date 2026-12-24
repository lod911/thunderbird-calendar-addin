import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Change } from '../core/calendar/types'
import { getItems, getTasks, listCalendars, onCalendarChange, onChange } from './calendar-data'

function fakeEvent() {
  const listeners = new Set<(value: unknown) => void>()
  return {
    listeners,
    addListener: (listener: (value: unknown) => void) => listeners.add(listener),
    removeListener: (listener: (value: unknown) => void) => listeners.delete(listener),
  }
}

const api = {
  listCalendars: vi.fn(async () => [{ id: 'k1' }]),
  getItems: vi.fn(async () => [{ calendarId: 'k1', items: [], durationMs: 1, error: null }]),
  getTasks: vi.fn(async () => []),
  onChange: fakeEvent(),
  onCalendarChange: fakeEvent(),
}

beforeEach(() => vi.stubGlobal('messenger', { calendarData: api }))
afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('Hülle um calendarData', () => {
  it('reicht das Lesen an das Experiment weiter', async () => {
    expect(await listCalendars()).toEqual([{ id: 'k1' }])
    expect(await getItems(10, 20)).toEqual([
      { calendarId: 'k1', items: [], durationMs: 1, error: null },
    ])
    expect(await getTasks('open')).toEqual([])

    expect(api.getItems).toHaveBeenCalledExactlyOnceWith(10, 20)
    expect(api.getTasks).toHaveBeenCalledExactlyOnceWith('open')
  })

  it('meldet Änderungen, bis der Zuhörer sich abmeldet', () => {
    const seen: Change[] = []
    const stop = onChange((change) => seen.push(change))
    const change = { what: 'added', item: { id: 'a' } }

    for (const listener of api.onChange.listeners) listener(change)
    stop()

    expect(seen).toEqual([change])
    expect(api.onChange.listeners.size).toBe(0)
  })

  it('meldet Änderungen an den Kalendern getrennt von denen an Einträgen', () => {
    const stop = onCalendarChange(() => undefined)

    expect(api.onCalendarChange.listeners.size).toBe(1)
    expect(api.onChange.listeners.size).toBe(0)
    stop()
    expect(api.onCalendarChange.listeners.size).toBe(0)
  })
})
