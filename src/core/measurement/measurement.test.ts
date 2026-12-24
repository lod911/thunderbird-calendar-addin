import { describe, expect, it, vi } from 'vitest'
import type { Calendar, CalendarItems, Item } from '../calendar/types'
import { type MeasurementSource, measureCalendars } from './measurement'

const calendar = (id: string, values: Partial<Calendar> = {}) =>
  ({ id, name: `Kalender ${id}`, type: 'storage', isDisabled: false, ...values }) as Calendar
const item = (recurrenceId: string | null = null) => ({ recurrenceId }) as Item
const reading = (calendarId: string, items: Item[], durationMs = 1): CalendarItems => ({
  calendarId,
  items,
  durationMs,
  error: null,
})

function source(values: Partial<MeasurementSource>): MeasurementSource {
  return {
    listCalendars: async () => [],
    getItems: async (_start, _end, ids) => (ids ?? []).map((id) => reading(id, [])),
    getTasks: async () => [],
    ...values,
  }
}

describe('measureCalendars', () => {
  it('liest jeden Kalender einzeln und nacheinander', async () => {
    const getItems = vi.fn(async (_start: number, _end: number, ids?: string[]) =>
      (ids ?? []).map((id) => reading(id, [])),
    )

    await measureCalendars(
      source({ listCalendars: async () => [calendar('a'), calendar('b')], getItems }),
      10,
      20,
    )

    expect(getItems.mock.calls).toEqual([
      [10, 20, ['a']],
      [10, 20, ['b']],
    ])
  })

  it('zählt Einträge, Vorkommen aus Serien und offene Aufgaben', async () => {
    const rows = await measureCalendars(
      source({
        listCalendars: async () => [calendar('a', { name: 'Büro', type: 'caldav' })],
        getItems: async () => [reading('a', [item(), item('r1'), item('r2')], 12.4)],
        getTasks: async () => [reading('a', [item(), item()]), reading('b', [item()])],
      }),
      10,
      20,
    )

    expect(rows).toEqual([
      {
        calendarId: 'a',
        name: 'Büro',
        type: 'caldav',
        items: 3,
        occurrences: 2,
        openTasks: 2,
        durationMs: 12,
        error: null,
      },
    ])
  })

  it('lässt abgeschaltete Kalender weg', async () => {
    const rows = await measureCalendars(
      source({ listCalendars: async () => [calendar('a', { isDisabled: true }), calendar('b')] }),
      10,
      20,
    )

    expect(rows.map((row) => row.calendarId)).toEqual(['b'])
  })

  it('zeigt den Fehler eines Kalenders und misst die anderen weiter', async () => {
    const rows = await measureCalendars(
      source({
        listCalendars: async () => [calendar('a'), calendar('b')],
        getItems: async (_start, _end, ids) =>
          ids?.[0] === 'a'
            ? [{ ...reading('a', []), error: 'Server antwortet nicht' }]
            : [reading('b', [item()])],
      }),
      10,
      20,
    )

    expect(rows.map((row) => [row.error, row.items])).toEqual([
      ['Server antwortet nicht', 0],
      [null, 1],
    ])
  })

  it('meldet einen Kalender, zu dem keine Antwort kommt', async () => {
    const rows = await measureCalendars(
      source({ listCalendars: async () => [calendar('a')], getItems: async () => [] }),
      10,
      20,
    )

    expect(rows[0]?.error).toBe('calendar-not-found')
  })
})
