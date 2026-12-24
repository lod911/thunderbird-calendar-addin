import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import messages from '../_locales/de/messages.json'
import type { Change } from '../core/calendar/types'
import {
  addItem,
  CalendarDataError,
  deleteItem,
  getItems,
  getTasks,
  listCalendars,
  modifyItem,
  moveItem,
  onCalendarChange,
  onChange,
  restoreItem,
} from './calendar-data'

const texts: Record<string, { message: string } | undefined> = messages
const i18n = { getMessage: (key: string) => texts[key]?.message ?? '' }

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
  addItem: vi.fn(async () => ({ id: 'neu' })),
  modifyItem: vi.fn(async () => ({ id: 'a' })),
  deleteItem: vi.fn(async () => undefined),
  moveItem: vi.fn(async (..._args: unknown[]) => ({ id: 'b' })),
  restoreItem: vi.fn(async (..._args: unknown[]) => ({ id: 'a' })),
  onChange: fakeEvent(),
  onCalendarChange: fakeEvent(),
}

beforeEach(() => vi.stubGlobal('messenger', { calendarData: api, i18n }))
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

  it('liest auf Wunsch nur die genannten Kalender', async () => {
    await getItems(10, 20, ['k1'])

    expect(api.getItems).toHaveBeenCalledExactlyOnceWith(10, 20, ['k1'])
  })

  it('schickt beim Ändern nur die Kennung des Eintrags über die Grenze', async () => {
    const item = { calendarId: 'k1', id: 'a', recurrenceId: null, title: 'Ganzer Eintrag' }

    await modifyItem(item, { title: 'Neu' })
    await deleteItem(item, { scope: 'this' })

    const ref = { calendarId: 'k1', id: 'a', recurrenceId: null }
    expect(api.modifyItem).toHaveBeenCalledExactlyOnceWith(ref, { title: 'Neu' }, 'all', false)
    expect(api.deleteItem).toHaveBeenCalledExactlyOnceWith(ref, 'this', false)
  })

  it('verständigt Eingeladene nur, wenn der Aufruf es ausdrücklich verlangt', async () => {
    const ref = { calendarId: 'k1', id: 'a', recurrenceId: null }
    const draft = { calendarId: 'k1', type: 'event', title: 'x', startMs: 0, endMs: 1 } as const

    await addItem(draft)
    await addItem(draft, { notify: true })
    await modifyItem(ref, { title: 'Neu' }, { scope: 'this', notify: true })
    await deleteItem(ref, { notify: true })

    expect(api.addItem.mock.calls).toEqual([
      [draft, false],
      [draft, true],
    ])
    expect(api.modifyItem).toHaveBeenCalledExactlyOnceWith(ref, { title: 'Neu' }, 'this', true)
    expect(api.deleteItem).toHaveBeenCalledExactlyOnceWith(ref, 'all', true)
  })

  it('zieht um, wandelt um und holt zurück, je nur mit der Kennung', async () => {
    const item = { calendarId: 'k1', id: 'a', recurrenceId: 'r1', title: 'Ganzer Eintrag' }
    const moved = { calendarId: 'k2', id: 'b', recurrenceId: null, title: 'Neu' }
    const ref = { calendarId: 'k1', id: 'a', recurrenceId: 'r1' }

    await moveItem(item, { calendarId: 'k2', type: 'task' }, { title: 'Neu' })
    await moveItem(item, { type: 'event' }, {}, { notify: true })
    await restoreItem(item)
    await restoreItem(item, moved)

    expect(api.moveItem.mock.calls).toEqual([
      [ref, { calendarId: 'k2', type: 'task' }, { title: 'Neu' }, false],
      [ref, { type: 'event' }, {}, true],
    ])
    expect(api.restoreItem.mock.calls).toEqual([
      [ref, null],
      [ref, { calendarId: 'k2', id: 'b', recurrenceId: null }],
    ])
  })

  it('macht aus dem Kennwort des Experiments eine lesbare Meldung', async () => {
    api.addItem.mockRejectedValueOnce(new Error('calendar-read-only'))
    const draft = { calendarId: 'k1', type: 'event', title: 'x', startMs: 0, endMs: 1 } as const

    const error = await addItem(draft).catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(CalendarDataError)
    expect(error).toMatchObject({
      code: 'calendar-read-only',
      message: 'Dieser Kalender ist schreibgeschützt.',
      detail: '',
    })
  })

  it('behält die Einzelheit eines Fehlers für die Fehlersuche', async () => {
    api.modifyItem.mockRejectedValueOnce(new Error('invalid-item: Unbekannt: titel'))
    api.deleteItem.mockRejectedValueOnce(new Error('An unexpected error occurred'))
    const ref = { calendarId: 'k1', id: 'a', recurrenceId: null }

    expect(await modifyItem(ref, {}).catch((caught: unknown) => caught)).toMatchObject({
      code: 'invalid-item',
      message: 'Diese Angaben lassen sich nicht speichern.',
      detail: 'Unbekannt: titel',
    })
    expect(await deleteItem(ref).catch((caught: unknown) => caught)).toMatchObject({
      code: 'failed',
      message: 'Thunderbird konnte die Änderung nicht speichern.',
      detail: 'An unexpected error occurred',
    })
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
