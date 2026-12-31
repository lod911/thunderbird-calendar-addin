import { describe, expect, it } from 'vitest'
import { fakeSource } from '../../../tests/support/fake-source'
import { calendar, item } from '../../../tests/support/items'
import { addDays } from '../time/week'
import { CalendarStore, LOST_OCCURRENCE, type StartSnapshot } from './calendar-store'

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

  describe('sucht das Vorkommen einer Serie, das zu einer Zeit beginnt', () => {
    const NINE = '20270112T080000Z'
    const occurrence = (more: Partial<Parameters<typeof item>[0]> = {}) =>
      item({
        id: 'serie',
        isSeries: true,
        recurrenceId: NINE,
        startMs: at(12, 9),
        endMs: at(12, 10),
        ...more,
      })

    it('und nimmt weder einen anderen Eintrag noch eines, das dann schon läuft', async () => {
      const store = await started(
        fakeSource([
          item({ id: 'anderer', startMs: at(12, 9), endMs: at(12, 10) }),
          occurrence({ recurrenceId: '20270112T070000Z', startMs: at(12, 8) }),
          occurrence({ title: 'Gesucht' }),
        ]),
      )
      const series = occurrence({ recurrenceId: null })

      expect((await store.occurrenceAt(series, at(12, 9)))?.title).toBe('Gesucht')
      expect(await store.occurrenceAt(series, at(12, 11))).toBeUndefined()
    })

    it('und frischt einen veralteten Stand im Vorrat auf', async () => {
      const source = fakeSource([occurrence({ title: 'Alt' })])
      const store = await started(source)
      await store.show(WEEK, NEXT)
      source.items.splice(0, 1, occurrence({ title: 'Neu' }))

      const found = await store.occurrenceAt(occurrence({ recurrenceId: null }), at(12, 9))

      expect(found?.title).toBe('Neu')
      expect(store.find(occurrence())).toBe(found)
      expect(titles(store)).toEqual(['Neu'])
    })

    it('und nimmt bei mehreren zur selben Zeit nur das mit der bekannten Kennung', async () => {
      // Die Ausnahme liegt auf der Zeit eines anderen Vorkommens
      const store = await started(
        fakeSource([
          occurrence({ recurrenceId: '20270111T080000Z', title: 'Ausnahme' }),
          occurrence({ title: 'Gesucht' }),
        ]),
      )

      expect((await store.occurrenceAt(occurrence(), at(12, 9)))?.title).toBe('Gesucht')
      const series = occurrence({ recurrenceId: null })
      expect(await store.occurrenceAt(series, at(12, 9))).toBeUndefined()
    })

    it('und nimmt eines, das sich nicht wiederfinden liess, nie in den Vorrat', async () => {
      const store = await started(fakeSource([occurrence()]))
      await store.show(WEEK, NEXT)
      const lost = occurrence({ recurrenceId: LOST_OCCURRENCE, title: 'Verloren' })

      const saving = store.modify(lost, { location: 'Zimmer 3' })
      expect(titles(store)).not.toContain('Verloren')
      await expect(saving).rejects.toThrow()
      expect(titles(store)).not.toContain('Verloren')
      await expect(store.remove(lost)).rejects.toThrow()
      expect(titles(store)).not.toContain('Verloren')
    })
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

  it('legt mehrere Termine auf einmal an und zeigt sie sofort', async () => {
    const source = fakeSource()
    const store = await started(source)
    await store.show(WEEK, NEXT)
    const draft = (day: number, title: string) => ({
      calendarId: 'work',
      type: 'event' as const,
      title,
      startMs: at(day, 9),
      endMs: at(day, 10),
    })

    const added = await store.addAll([draft(12, 'Erster'), draft(13, 'Zweiter')], { notify: true })

    expect(added.map(({ title }) => title)).toEqual(['Erster', 'Zweiter'])
    expect(titles(store)).toEqual(['Erster', 'Zweiter'])
    expect(source.callsOf('addItems')[0]?.[1]).toEqual({ notify: true })
  })

  it('findet die Gruppe verknüpfter Termine nach Beginn geordnet, auch ausserhalb der Anzeige', async () => {
    const linked = (title: string, day: number, linkId: string | null = 'g') =>
      item({ title, linkId, startMs: at(day, 9), endMs: at(day, 10) })
    const store = await started(
      fakeSource([linked('Später', 60), linked('Früher', 12), linked('Allein', 13, null)]),
    )

    expect((await store.linked('g')).map(({ title }) => title)).toEqual(['Früher', 'Später'])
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

  it('nennt vor jedem Schreiben die Einträge, die es berührt', async () => {
    const event = item({ id: 'a', title: 'Sitzung' })
    const store = await started(
      fakeSource([event], [calendar(), calendar({ id: 'home', name: 'Privat' })]),
    )
    const touched: string[][] = []
    const stop = store.onWrite((keys) => touched.push(keys))

    const saved = await store.modify(event, { location: 'Bern' })
    const moved = await store.move(saved, { calendarId: 'home' }, {})
    await store.bringBack(saved, moved)
    await store.remove(saved)
    stop()
    await store.bringBack(saved)

    expect(touched).toEqual([['work\na'], ['work\na'], ['work\na', 'home\na'], ['work\na']])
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

  describe('heute erledigte Aufgaben (V140)', () => {
    const NOW = at(12, 9, 40)
    const TODAY = at(12)
    const chore = (title: string, fields = {}) =>
      item({ title, type: 'task', startMs: at(5, 10), endMs: at(5, 10, 30), ...fields })
    const doneTitles = (store: CalendarStore) => store.doneTasks().map((task) => task.title)

    it('liest die seit heute früh abgehakten, gleich wann sie fällig waren', async () => {
      const source = fakeSource([
        chore('Heute erledigt', { isCompleted: true, completedMs: at(12, 8) }),
        chore('Gestern erledigt', { isCompleted: true, completedMs: at(11, 17) }),
        chore('Offen'),
      ])
      const store = await started(source)
      expect(store.doneTasks()).toEqual([])

      await store.watchDone(TODAY)

      expect(doneTitles(store)).toEqual(['Heute erledigt'])
      expect(source.callsOf('getDoneTasks')).toEqual([[TODAY]])
    })

    it('führt eine eben abgehakte Aufgabe sofort als erledigt, mit dem Zeitpunkt', async () => {
      const task = chore('Belege')
      const source = fakeSource([{ ...task }])
      const store = await started(source, { now: () => NOW })
      await store.watchDone(TODAY)
      // Thunderbird antwortet erst später
      source.now = () => NOW + 1000
      const release = source.holdWrites()

      const saving = store.modify(task, { isCompleted: true })

      expect(store.doneTasks()).toMatchObject([{ title: 'Belege', completedMs: NOW }])
      release()
      await saving
      // Danach gilt, was Thunderbird gespeichert hat
      expect(store.doneTasks()).toMatchObject([{ title: 'Belege', completedMs: NOW + 1000 }])
    })

    it('nimmt eine wieder geöffnete Aufgabe aus den erledigten', async () => {
      const task = chore('Belege', { isCompleted: true, completedMs: at(12, 8) })
      const source = fakeSource([{ ...task }])
      const store = await started(source, { now: () => NOW })
      await store.watchDone(TODAY)

      await store.modify(task, { isCompleted: false })

      expect(store.doneTasks()).toEqual([])
      expect(store.openTasks()).toMatchObject([{ title: 'Belege', completedMs: null }])
    })

    it('übernimmt, was Thunderbird als abgehakt oder wieder offen meldet', async () => {
      const task = chore('Belege')
      const source = fakeSource([{ ...task }])
      const store = await started(source)
      await store.watchDone(TODAY)

      source.emit({
        what: 'modified',
        item: { ...task, isCompleted: true, completedMs: at(12, 9) },
      })
      expect(doneTitles(store)).toEqual(['Belege'])

      source.emit({ what: 'modified', item: task })
      expect(store.doneTasks()).toEqual([])
    })

    it('springt zurück, wenn das Abhaken scheitert', async () => {
      const task = chore('Belege')
      const source = fakeSource([{ ...task }])
      const store = await started(source, { now: () => NOW })
      await store.watchDone(TODAY)
      source.failNextWrite('Server nicht erreichbar')

      await expect(store.modify(task, { isCompleted: true })).rejects.toThrow()

      expect(store.doneTasks()).toEqual([])
      expect(store.openTasks()).toMatchObject([{ title: 'Belege' }])
    })

    it('liest die Zeilen der Aufgaben nicht, solange niemand danach fragt', async () => {
      const source = fakeSource([chore('Belege')])
      const store = await started(source)
      source.emit({ what: 'modified', item: source.items[0] ?? chore('x') })
      await settled()

      expect(store.taskRows()).toEqual([])
      expect(source.callsOf('getTaskRows')).toEqual([])
    })

    it('liest die erledigten neu, wenn sich die Kalender ändern', async () => {
      const source = fakeSource([chore('Belege', { isCompleted: true, completedMs: at(12, 8) })])
      const store = await started(source)
      await store.watchDone(TODAY)
      source.items.push(
        chore('Im neuen Kalender', {
          calendarId: 'private',
          isCompleted: true,
          completedMs: at(12, 9),
        }),
      )
      source.calendars.push(calendar({ id: 'private', name: 'Privat' }))

      source.emitCalendar({ what: 'added', calendarId: 'private' })
      await settled()

      expect(doneTitles(store).sort()).toEqual(['Belege', 'Im neuen Kalender'])
    })
  })

  describe('Zeilen für den Tab der Aufgaben', () => {
    const task = (title: string, fields: Parameters<typeof item>[0] = {}) =>
      item({ title, type: 'task', startMs: at(12), endMs: at(12), isAllDay: true, ...fields })
    const rowTitles = (store: CalendarStore) =>
      store
        .taskRows()
        .map((row) => row.title)
        .sort()

    it('liest alle Aufgaben, offene und erledigte, aber keine Termine', async () => {
      const source = fakeSource([
        task('Offen'),
        task('Erledigt', { isCompleted: true, completedMs: at(3) }),
        task('Ungeplant', { startMs: null, endMs: null }),
        item({ title: 'Termin' }),
      ])
      const store = await started(source)
      let drawn = 0
      store.subscribe(() => {
        drawn += 1
      })

      await store.watchTaskRows()

      expect(rowTitles(store)).toEqual(['Erledigt', 'Offen', 'Ungeplant'])
      expect(drawn).toBe(1)
    })

    it('zeigt eine Serie in einer Zeile und rückt nach Thunderbirds Meldung weiter', async () => {
      const first = task('Rapport', { id: 'serie', isSeries: true, recurrenceId: '20270112' })
      const second = { ...first, recurrenceId: '20270119', startMs: at(19), endMs: at(19) }
      const source = fakeSource([first, second])
      const store = await started(source)
      await store.watchTaskRows()
      expect(store.taskRows()).toMatchObject([{ recurrenceId: '20270112' }])

      await store.modify(first, { isCompleted: true }, { scope: 'this' })
      await settled()

      expect(store.taskRows()).toMatchObject([{ recurrenceId: '20270119', isCompleted: false }])
    })

    it('ändert eine Zeile sofort und springt zurück, wenn das Speichern scheitert', async () => {
      const belege = task('Belege')
      const source = fakeSource([{ ...belege }])
      const store = await started(source)
      await store.watchTaskRows()
      const release = source.holdWrites()

      const saving = store.modify(belege, { title: 'Belege prüfen' })
      expect(rowTitles(store)).toEqual(['Belege prüfen'])
      release()
      await saving

      source.failNextWrite('Server nicht erreichbar')
      await expect(store.modify(belege, { isCompleted: true })).rejects.toThrow()
      expect(store.taskRows()).toMatchObject([{ isCompleted: false }])
    })

    it('führt neue, gelöschte und von aussen geänderte Aufgaben nach', async () => {
      const belege = task('Belege')
      const source = fakeSource([belege])
      const store = await started(source)
      await store.watchTaskRows()

      await store.add({ calendarId: 'work', type: 'task', title: 'Neu' })
      expect(rowTitles(store)).toEqual(['Belege', 'Neu'])

      await store.remove(belege)
      expect(rowTitles(store)).toEqual(['Neu'])

      source.items.push(task('Vom Handy'))
      source.emit({ what: 'added', item: source.items.at(-1) ?? belege })
      await settled()
      expect(rowTitles(store)).toEqual(['Neu', 'Vom Handy'])
    })

    it('liest nach einer Meldung zu einem Termin nicht neu', async () => {
      const source = fakeSource([task('Belege'), item({ title: 'Termin' })])
      const store = await started(source)
      await store.watchTaskRows()

      source.emit({ what: 'modified', item: source.items[1] ?? item() })
      await settled()

      expect(source.callsOf('getTaskRows')).toHaveLength(1)
    })

    it('liest neu, wenn sich die Kalender ändern, und auf Wunsch', async () => {
      const source = fakeSource([task('Belege')])
      const store = await started(source)
      await store.watchTaskRows()
      source.items.push(task('Im neuen Kalender', { calendarId: 'private' }))
      source.calendars.push(calendar({ id: 'private', name: 'Privat' }))

      source.emitCalendar({ what: 'added', calendarId: 'private' })
      await settled()
      expect(rowTitles(store)).toEqual(['Belege', 'Im neuen Kalender'])

      source.items.push(task('Still dazugekommen'))
      await store.watchTaskRows()
      expect(rowTitles(store)).toEqual(['Belege', 'Im neuen Kalender', 'Still dazugekommen'])
    })

    it('nennt den Fehler, wenn ein Kalender seine Aufgaben nicht hergibt', async () => {
      const source = fakeSource([task('Belege')])
      const store = await started(source)
      const read = source.getTaskRows
      source.getTaskRows = async () =>
        (await read()).map((entry) => ({ ...entry, items: [], error: 'kein Netz' }))

      await store.watchTaskRows()

      expect(store.taskRowErrors()).toEqual(['work'])
    })
  })
})
