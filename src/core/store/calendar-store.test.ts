import { describe, expect, it } from 'vitest'
import { fakeSource } from '../../../tests/support/fake-source'
import { calendar, item } from '../../../tests/support/items'
import { addDays } from '../time/week'
import { CalendarStore, type StartSnapshot } from './calendar-store'

const at = (d: number, h = 0, min = 0) => new Date(2027, 0, d, h, min).getTime()
const WEEK = at(11)
const NEXT = at(18)
const titles = (store: CalendarStore, from = WEEK, to = NEXT) =>
  store
    .itemsIn(from, to)
    .map((i) => i.title)
    .sort()
/** Wartet, bis angestossene Arbeit im Hintergrund fertig ist */
const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 5))

async function started(
  source = fakeSource(),
  persistence?: ConstructorParameters<typeof CalendarStore>[1],
) {
  const store = new CalendarStore(source, { reloadDelayMs: 0, ...persistence })
  await store.start()
  return store
}

describe('Speicher des Kalender-Tabs', () => {
  it('liest beim Start die Kalender und die offenen Aufgaben', async () => {
    const source = fakeSource(
      [
        item({ title: 'Ungeplant', type: 'task', startMs: null, endMs: null }),
        item({ title: 'Erledigt', type: 'task', startMs: null, endMs: null, isCompleted: true }),
      ],
      [calendar(), calendar({ id: 'private', name: 'Privat' })],
    )

    const store = await started(source)

    expect(store.calendars.map((c) => c.name)).toEqual(['Arbeit', 'Privat'])
    expect(store.openTasks().map((t) => t.title)).toEqual(['Ungeplant'])
  })

  it('zeigt den Zeitraum und holt danach die Nachbarn in den Vorrat', async () => {
    const source = fakeSource([
      item({ title: 'Jetzt' }),
      item({ title: 'Später', startMs: at(19, 9), endMs: at(19, 10) }),
    ])
    const store = await started(source)
    let notified = 0
    store.subscribe(() => {
      notified += 1
    })

    await store.show(WEEK, NEXT)

    expect(titles(store)).toEqual(['Jetzt'])
    expect(notified).toBeGreaterThan(0)
    await settled()
    expect(source.callsOf('getItems')).toEqual([
      [WEEK, NEXT],
      [addDays(WEEK, -7), WEEK],
      [NEXT, addDays(NEXT, 7)],
    ])
    expect(titles(store, NEXT, addDays(NEXT, 7))).toEqual(['Später'])
  })

  it('liest den sichtbaren Zeitraum für sich, ohne auf ein grösseres Lesen zu warten (V114)', async () => {
    const base = fakeSource([item({ title: 'Jetzt' })])
    let releaseMonths = () => {}
    const months = new Promise<void>((resolve) => {
      releaseMonths = resolve
    })
    // Das Lesen mehrerer Monate dauert; eine Woche ist sofort da
    const source: typeof base = {
      ...base,
      getItems: async (startMs, endMs, calendarIds) => {
        if (endMs - startMs > addDays(0, 7)) await months
        return base.getItems(startMs, endMs, calendarIds)
      },
    }
    const store = await started(source)

    // Die Monatsleiste meldet sich im selben Zug zuerst, erst danach der sichtbare Zeitraum
    const preloaded = store.preload(at(1), at(60))
    const shown = store.show(WEEK, NEXT)
    const waited = await Promise.race([shown.then(() => 'gezeigt'), settled().then(() => 'wartet')])

    expect(waited).toBe('gezeigt')
    expect(titles(store)).toEqual(['Jetzt'])
    expect(base.callsOf('getItems')[0]).toEqual([WEEK, NEXT])

    releaseMonths()
    await preloaded
    expect(store.isLoaded(at(1), at(60))).toBe(true)
  })

  it('liest nach einer Meldung von Thunderbird nur den betroffenen Kalender neu', async () => {
    const source = fakeSource([], [calendar(), calendar({ id: 'private' })])
    const store = await started(source)
    await store.show(WEEK, NEXT)
    await settled()
    source.calls.length = 0
    const added = item({ title: 'Vom Handy', calendarId: 'private' })
    source.items.push(added)

    source.emit({ what: 'added', item: added })
    await settled()

    expect(titles(store)).toEqual(['Vom Handy'])
    expect(source.callsOf('getItems')[0]).toEqual([WEEK, NEXT, ['private']])
  })

  it('fasst viele Meldungen kurz nacheinander zu einem Lesen zusammen', async () => {
    const source = fakeSource()
    const store = await started(source)
    await store.show(WEEK, NEXT)
    await settled()
    source.calls.length = 0

    for (let n = 0; n < 20; n += 1) source.emit({ what: 'added', item: item() })
    await settled()

    expect(source.callsOf('getItems').filter(([start]) => start === WEEK)).toHaveLength(1)
  })

  it('verschiebt sofort und speichert im Hintergrund', async () => {
    const meeting = item({ title: 'Sitzung' })
    const source = fakeSource([meeting])
    const store = await started(source)
    await store.show(WEEK, NEXT)

    const saving = store.modify(
      meeting,
      { startMs: at(13, 14), endMs: at(13, 15) },
      { notify: true },
    )

    expect(store.itemsIn(WEEK, NEXT)[0]?.startMs).toBe(at(13, 14))
    await saving
    expect(source.callsOf('modifyItem')).toEqual([
      [
        { calendarId: 'work', id: meeting.id, recurrenceId: null },
        { startMs: at(13, 14), endMs: at(13, 15) },
        { notify: true },
      ],
    ])
  })

  it('springt zurück, wenn das Speichern scheitert', async () => {
    const meeting = item({ title: 'Sitzung' })
    const source = fakeSource([meeting])
    const store = await started(source)
    await store.show(WEEK, NEXT)
    source.failNextWrite('Dieser Kalender ist schreibgeschützt.')

    const saving = store.modify(meeting, { startMs: at(13, 14), endMs: at(13, 15) })

    await expect(saving).rejects.toThrow('schreibgeschützt')
    expect(store.itemsIn(WEEK, NEXT)[0]?.startMs).toBe(at(12, 9))
  })

  it('nimmt eine eingeplante Aufgabe sofort aus den ungeplanten', async () => {
    const task = item({ title: 'Budget', type: 'task', startMs: null, endMs: null })
    const source = fakeSource([task])
    const store = await started(source)
    await store.show(WEEK, NEXT)

    const saving = store.modify(task, { startMs: at(13, 8), endMs: at(13, 9), isAllDay: false })

    expect(store.openTasks()[0]?.startMs).toBe(at(13, 8))
    expect(titles(store)).toEqual(['Budget'])
    await saving
  })

  it('führt abgehakte Aufgaben nicht mehr als offen', async () => {
    const task = item({ title: 'Budget', type: 'task', startMs: null, endMs: null })
    const source = fakeSource([task])
    const store = await started(source)

    await store.modify(task, { isCompleted: true })

    expect(store.openTasks()).toEqual([])
  })

  it('legt an und löscht über die Quelle', async () => {
    const source = fakeSource()
    const store = await started(source)
    await store.show(WEEK, NEXT)

    const added = await store.add({
      calendarId: 'work',
      type: 'event',
      title: 'Neu',
      startMs: at(12, 9),
      endMs: at(12, 10),
    })
    expect(titles(store)).toEqual(['Neu'])
    await store.remove(added, { scope: 'this' })

    expect(titles(store)).toEqual([])
    expect(source.callsOf('deleteItem')[0]?.[1]).toEqual({ scope: 'this' })
  })

  it('findet einen Eintrag anhand seiner Kennung, auch eine ungeplante Aufgabe', async () => {
    const event = item({ id: 'a', title: 'Sitzung', startMs: at(12, 9), endMs: at(12, 10) })
    const loose = item({ id: 't', type: 'task', title: 'Belege', startMs: null, endMs: null })
    const store = await started(fakeSource([event, loose]))
    await store.show(WEEK, NEXT)

    expect(store.find({ calendarId: 'work', id: 'a', recurrenceId: null })?.title).toBe('Sitzung')
    expect(store.find(loose)?.title).toBe('Belege')
    expect(store.find({ calendarId: 'work', id: 'fehlt', recurrenceId: null })).toBeUndefined()
  })

  it('zieht in einen anderen Kalender um und macht eine Aufgabe zum Termin', async () => {
    const task = item({ id: 't', type: 'task', title: 'Offerte', startMs: null, endMs: null })
    const source = fakeSource([task], [calendar(), calendar({ id: 'home', name: 'Privat' })])
    const store = await started(source)
    await store.show(WEEK, NEXT)

    const moved = await store.move(
      task,
      { calendarId: 'home', type: 'event' },
      { startMs: at(12, 9), endMs: at(12, 10) },
    )

    expect(moved).toMatchObject({ calendarId: 'home', type: 'event', startMs: at(12, 9) })
    expect(store.openTasks()).toEqual([])
    expect(store.itemsIn(WEEK, NEXT).map((i) => [i.title, i.calendarId])).toEqual([
      ['Offerte', 'home'],
    ])
  })

  it('holt Gelöschtes zurück und räumt weg, was an seine Stelle trat', async () => {
    const event = item({ id: 'a', title: 'Sitzung', startMs: at(12, 9), endMs: at(12, 10) })
    const source = fakeSource([event], [calendar(), calendar({ id: 'home', name: 'Privat' })])
    const store = await started(source)
    await store.show(WEEK, NEXT)

    await store.remove(event)
    await store.bringBack(event)
    expect(titles(store)).toEqual(['Sitzung'])

    const moved = await store.move(event, { calendarId: 'home' }, {})
    await store.bringBack(event, moved)

    expect(store.itemsIn(WEEK, NEXT).map((i) => [i.title, i.calendarId])).toEqual([
      ['Sitzung', 'work'],
    ])
    expect(source.items.map((i) => i.calendarId)).toEqual(['work'])
  })

  it('nimmt neue Kalender auf und vergisst entfernte', async () => {
    const source = fakeSource([item({ title: 'Alt' })])
    const store = await started(source)
    await store.show(WEEK, NEXT)
    await settled()

    source.calendars = [calendar({ id: 'neu', name: 'Neu' })]
    source.items = [item({ title: 'Frisch', calendarId: 'neu' })]
    source.emitCalendar({ what: 'removed', calendarId: 'work' })
    source.emitCalendar({ what: 'added', calendarId: 'neu' })
    await settled()

    expect(store.calendars.map((c) => c.name)).toEqual(['Neu'])
    expect(titles(store)).toEqual(['Frisch'])
  })

  it('zeigt beim Start den Stand vom letzten Mal, bevor Thunderbird antwortet', async () => {
    const source = fakeSource([
      item({ title: 'Sitzung' }),
      item({ title: 'Offen', type: 'task', startMs: null, endMs: null }),
    ])
    let saved: StartSnapshot | undefined
    const first = await started(source, {
      now: () => at(12, 9),
      save: async (snapshot) => {
        saved = snapshot
      },
    })
    await first.show(WEEK, NEXT)
    await settled()
    expect(saved).toBeDefined()

    const release = source.hold()
    const second = new CalendarStore(source, { reloadDelayMs: 0, now: () => at(12, 9) })
    second.restore(saved)

    expect(titles(second)).toEqual(['Sitzung'])
    expect(second.calendars.map((c) => c.name)).toEqual(['Arbeit'])
    expect(second.openTasks().map((t) => t.title)).toEqual(['Offen'])
    release()
  })

  it('meldet Kalender, die sich nicht lesen liessen', async () => {
    const source = fakeSource()
    source.getItems = async () => [
      { calendarId: 'work', items: [], durationMs: 1, error: 'offline' },
    ]
    const store = await started(source)

    await store.show(WEEK, NEXT)

    expect(store.failedCalendars()).toEqual(['work'])
  })

  it('hört nach dem Schliessen nicht mehr auf Meldungen', async () => {
    const source = fakeSource()
    const store = await started(source)
    await store.show(WEEK, NEXT)
    await settled()
    store.stop()
    source.calls.length = 0

    source.emit({ what: 'added', item: item() })
    await settled()

    expect(source.calls).toEqual([])
  })
})
