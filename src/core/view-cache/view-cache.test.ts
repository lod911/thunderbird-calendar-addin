import { describe, expect, it } from 'vitest'
import { item } from '../../../tests/support/items'
import type { CalendarItems, Item } from '../calendar/types'
import { addDays } from '../time/week'
import { type ItemReader, ViewCache } from './view-cache'

const at = (d: number, h = 0, min = 0) => new Date(2027, 0, d, h, min).getTime()
const WEEK = at(11)
const NEXT = at(18)

/** Quelle mit festen Einträgen; merkt sich jeden Aufruf */
function source(stored: Item[], errors: Record<string, string> = {}) {
  const calls: { startMs: number; endMs: number; calendarIds?: string[] }[] = []
  const read: ItemReader = async (startMs, endMs, calendarIds) => {
    calls.push(calendarIds ? { startMs, endMs, calendarIds } : { startMs, endMs })
    const ids = calendarIds ?? [
      ...new Set([...stored.map((i) => i.calendarId), ...Object.keys(errors)]),
    ]
    return ids.map(
      (calendarId): CalendarItems => ({
        calendarId,
        items: errors[calendarId]
          ? []
          : stored.filter(
              (i) =>
                i.calendarId === calendarId &&
                i.startMs !== null &&
                i.startMs < endMs &&
                (i.endMs ?? i.startMs) >= startMs,
            ),
        durationMs: 1,
        error: errors[calendarId] ?? null,
      }),
    )
  }
  return { read, calls, stored }
}

const ids = (items: Item[]) => items.map((i) => i.id).sort()

describe('Zwischenspeicher der Anzeige', () => {
  it('liest einen Zeitraum in einem Aufruf und liefert seine Einträge', async () => {
    const { read, calls } = source([
      item({ id: 'a', startMs: at(12, 9), endMs: at(12, 10) }),
      item({ id: 'b', startMs: at(20, 9), endMs: at(20, 10) }),
    ])
    const cache = new ViewCache(read)

    await cache.ensure(WEEK, addDays(NEXT, 7))

    expect(calls).toEqual([{ startMs: WEEK, endMs: addDays(NEXT, 7) }])
    expect(ids(cache.itemsIn(WEEK, NEXT))).toEqual(['a'])
    expect(ids(cache.itemsIn(WEEK, addDays(NEXT, 7)))).toEqual(['a', 'b'])
  })

  it('liest einen vorhandenen Zeitraum nicht noch einmal', async () => {
    const { read, calls } = source([])
    const cache = new ViewCache(read)

    await cache.ensure(WEEK, NEXT)
    await cache.ensure(WEEK, NEXT)

    expect(calls).toHaveLength(1)
    expect(cache.isLoaded(WEEK, NEXT)).toBe(true)
    expect(cache.isLoaded(WEEK, addDays(NEXT, 7))).toBe(false)
  })

  it('liest nur die Wochen nach, die fehlen', async () => {
    const { read, calls } = source([])
    const cache = new ViewCache(read)

    await cache.ensure(WEEK, NEXT)
    await cache.ensure(addDays(WEEK, -7), addDays(NEXT, 7))

    expect(calls.slice(1)).toEqual([
      { startMs: addDays(WEEK, -7), endMs: WEEK },
      { startMs: NEXT, endMs: addDays(NEXT, 7) },
    ])
  })

  it('liest den sichtbaren Zeitraum für sich, auch wenn ein grösseres Lesen ihn schon holt', async () => {
    const { read, calls } = source([item({ id: 'a' })])
    let releaseBig = () => {}
    const big = new Promise<void>((resolve) => {
      releaseBig = resolve
    })
    const cache = new ViewCache(async (startMs, endMs, calendarIds) => {
      if (endMs - startMs > addDays(0, 7)) await big
      return read(startMs, endMs, calendarIds)
    })

    const months = cache.ensure(at(4), at(32))
    await cache.ensure(WEEK, NEXT, true)

    expect(ids(cache.itemsIn(WEEK, NEXT))).toEqual(['a'])
    // Ein zweites Mal wird dieselbe Woche nicht gelesen: Das laufende Lesen deckt sich
    await cache.ensure(WEEK, NEXT, true)
    // Die Quelle des Tests zählt einen Aufruf erst, wenn er antwortet: Das grosse Lesen hängt noch
    expect(calls.map(({ startMs, endMs }) => [startMs, endMs])).toEqual([[WEEK, NEXT]])

    releaseBig()
    await months
    expect(calls.map(({ startMs, endMs }) => [startMs, endMs])).toEqual([
      [WEEK, NEXT],
      [at(4), at(32)],
    ])
    expect(ids(cache.itemsIn(WEEK, NEXT))).toEqual(['a'])
    expect(cache.isLoaded(at(4), at(32))).toBe(true)
  })

  it('rundet auf ganze Wochen, damit ein Tag mitten in der Woche die Woche füllt', async () => {
    const { read, calls } = source([])
    const cache = new ViewCache(read)

    await cache.ensure(at(13), at(14))

    expect(calls).toEqual([{ startMs: WEEK, endMs: NEXT }])
  })

  it('zeigt einen Eintrag über zwei Wochen in jeder Woche, aber nur einmal', async () => {
    const { read } = source([
      item({ id: 'ferien', startMs: at(15), endMs: at(21), isAllDay: true }),
    ])
    const cache = new ViewCache(read)

    await cache.ensure(WEEK, addDays(NEXT, 7))

    expect(ids(cache.itemsIn(WEEK, NEXT))).toEqual(['ferien'])
    expect(ids(cache.itemsIn(NEXT, addDays(NEXT, 7)))).toEqual(['ferien'])
    expect(ids(cache.itemsIn(WEEK, addDays(NEXT, 7)))).toEqual(['ferien'])
  })

  it('behält die Einträge der anderen Kalender, wenn einer einen Fehler meldet', async () => {
    const { read } = source([item({ id: 'a' })], { nextcloud: 'offline' })
    const cache = new ViewCache(read)

    await cache.ensure(WEEK, NEXT)

    expect(ids(cache.itemsIn(WEEK, NEXT))).toEqual(['a'])
    expect(cache.errors()).toEqual(new Map([['nextcloud', 'offline']]))
  })

  it('setzt einen geänderten Eintrag sofort an seinen neuen Ort', async () => {
    const original = item({ id: 'a', startMs: at(12, 9), endMs: at(12, 10) })
    const { read } = source([original])
    const cache = new ViewCache(read)
    await cache.ensure(WEEK, addDays(NEXT, 7))

    cache.put({ ...original, startMs: at(19, 9), endMs: at(19, 10) })

    expect(cache.itemsIn(WEEK, NEXT)).toEqual([])
    expect(cache.itemsIn(NEXT, addDays(NEXT, 7))[0]?.startMs).toBe(at(19, 9))
  })

  it('unterscheidet die Vorkommen einer Serie', async () => {
    const first = item({
      id: 's',
      recurrenceId: '20270112T080000Z',
      startMs: at(12, 9),
      endMs: at(12, 10),
    })
    const second = item({
      id: 's',
      recurrenceId: '20270113T080000Z',
      startMs: at(13, 9),
      endMs: at(13, 10),
    })
    const { read } = source([first, second])
    const cache = new ViewCache(read)
    await cache.ensure(WEEK, NEXT)

    cache.remove(first)

    expect(cache.itemsIn(WEEK, NEXT).map((i) => i.recurrenceId)).toEqual(['20270113T080000Z'])
  })

  it('liest nach einer Änderung nur den betroffenen Kalender neu', async () => {
    const src = source([item({ id: 'a' }), item({ id: 'p', calendarId: 'private' })])
    const cache = new ViewCache(src.read)
    await cache.ensure(WEEK, NEXT)
    src.stored.push(item({ id: 'neu', calendarId: 'private' }))

    await cache.reloadCalendar('private', WEEK, NEXT)

    expect(src.calls[1]).toEqual({ startMs: WEEK, endMs: NEXT, calendarIds: ['private'] })
    expect(ids(cache.itemsIn(WEEK, NEXT))).toEqual(['a', 'neu', 'p'])
  })

  it('liest danach auch die übrigen geladenen Wochen dieses Kalenders neu', async () => {
    const src = source([
      item({ id: 'p', calendarId: 'private', startMs: at(20, 9), endMs: at(20, 10) }),
    ])
    const cache = new ViewCache(src.read)
    await cache.ensure(WEEK, addDays(NEXT, 7))
    src.stored.length = 0

    await cache.reloadCalendar('private', WEEK, NEXT)

    expect(src.calls.slice(1)).toEqual([
      { startMs: WEEK, endMs: NEXT, calendarIds: ['private'] },
      { startMs: NEXT, endMs: addDays(NEXT, 7), calendarIds: ['private'] },
    ])
    expect(cache.itemsIn(NEXT, addDays(NEXT, 7))).toEqual([])
  })

  it('vergisst einen entfernten Kalender', async () => {
    const { read } = source([item({ id: 'a' }), item({ id: 'p', calendarId: 'private' })])
    const cache = new ViewCache(read)
    await cache.ensure(WEEK, NEXT)

    cache.dropCalendar('private')

    expect(ids(cache.itemsIn(WEEK, NEXT))).toEqual(['a'])
  })

  it('übersteht eine veraltete Antwort: Die jüngere Anfrage gewinnt', async () => {
    const gate = Promise.withResolvers<void>()
    let call = 0
    const cache = new ViewCache(async (_s, _e, calendarIds) => {
      call += 1
      const mine = call
      if (mine === 2) await gate.promise
      const stale = mine === 2
      return [
        {
          calendarId: calendarIds?.[0] ?? 'work',
          items: mine === 1 ? [] : [item({ id: stale ? 'alt' : 'neu' })],
          durationMs: 1,
          error: null,
        },
      ]
    })
    await cache.ensure(WEEK, NEXT)

    const slow = cache.reloadCalendar('work', WEEK, NEXT)
    const fast = cache.reloadCalendar('work', WEEK, NEXT)
    await fast
    gate.resolve()
    await slow

    expect(ids(cache.itemsIn(WEEK, NEXT))).toEqual(['neu'])
  })

  it('gibt einen Stand her, mit dem der Tab beim Start sofort etwas zeigt', async () => {
    const { read } = source([item({ id: 'a' })])
    const cache = new ViewCache(read)
    await cache.ensure(WEEK, NEXT)

    const restored = new ViewCache(async () => [])
    restored.restore(cache.snapshot(WEEK, NEXT))

    expect(restored.isLoaded(WEEK, NEXT)).toBe(false)
    expect(ids(restored.itemsIn(WEEK, NEXT))).toEqual(['a'])
  })

  it('nimmt einen unlesbaren Stand nicht an', () => {
    const cache = new ViewCache(async () => [])

    cache.restore({ weeks: 'kaputt' })
    cache.restore(null)

    expect(cache.itemsIn(WEEK, NEXT)).toEqual([])
  })
})
