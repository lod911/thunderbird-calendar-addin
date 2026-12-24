import { describe, expect, it } from 'vitest'
import { calendar, item } from '../../../tests/support/items'
import { t } from '../../../tests/support/texts'
import type { DraftContext } from '../panel/draft'
import { DEFAULT_SETTINGS } from '../settings/settings'
import { conversionOf, itemMenu, shiftOf } from './item-menu'

const at = (day: number, hour = 0, minute = 0) => new Date(2027, 0, day, hour, minute).getTime()
const context = (
  settings: Partial<DraftContext['settings']> = {},
  calendars = [calendar(), calendar({ id: 'events', name: 'Nur Termine', supportsTasks: false })],
): DraftContext => ({
  settings: { ...DEFAULT_SETTINGS, ...settings },
  calendars,
  // Dienstag, 12. Januar 2027
  nowMs: at(12, 9, 40),
})
const chore = (fields = {}) =>
  item({
    id: 'belege',
    type: 'task',
    title: 'Belege',
    startMs: at(12, 8),
    endMs: at(12, 8, 30),
    ...fields,
  })
const meeting = (fields = {}) =>
  item({ id: 'sitzung', title: 'Sitzung', startMs: at(12, 9), endMs: at(12, 10), ...fields })
const labels = (entry: ReturnType<typeof item>, ctx = context()) =>
  itemMenu(entry, ctx, t).groups.map((group) => [
    group.label ?? '',
    ...group.entries.map((line) => line.label),
  ])

describe('Rechtsklick-Menü am Eintrag (V36)', () => {
  it('bietet bei einer Aufgabe Umwandeln, Abhaken, Verschieben und Bearbeiten', () => {
    const menu = itemMenu(chore(), context(), t)

    expect(menu.title).toBe('Aufgabe «Belege»')
    expect(labels(chore())).toEqual([
      ['', 'In Termin umwandeln', 'Erledigt'],
      ['Verschieben auf', 'Nächster Tag, 08:00', 'In 3 Tagen, 08:00', 'Nächste Woche, 08:00'],
      ['', 'Bearbeiten …'],
    ])
    expect(menu.groups[0]?.entries.map((line) => line.command)).toEqual([
      { id: 'convert', type: 'event' },
      { id: 'toggle' },
    ])
    expect(menu.groups[1]?.entries[2]?.command).toEqual({ id: 'shift', key: 'week' })
  })

  it('bietet bei einem Termin kein Abhaken und nennt eine erledigte Aufgabe «Wieder offen»', () => {
    expect(itemMenu(meeting(), context(), t).title).toBe('Termin «Sitzung»')
    expect(labels(meeting())[0]).toEqual(['', 'In Aufgabe umwandeln'])
    expect(labels(chore({ isCompleted: true }))[0]).toEqual([
      '',
      'In Termin umwandeln',
      'Wieder offen',
    ])
  })

  it('nennt beim Verschieben die Zeit, die der Eintrag danach hat', () => {
    const allDay = meeting({ isAllDay: true, startMs: at(12), endMs: at(13) })
    const loose = chore({ startMs: null, endMs: null })

    expect(labels(allDay)[1]).toEqual([
      'Verschieben auf',
      'Nächster Tag',
      'In 3 Tagen',
      'Nächste Woche',
    ])
    // Ohne Datum gilt der Standard der Art
    expect(labels(loose)[1]?.[1]).toBe('Nächster Tag, 08:00')
    expect(labels(loose, context({ newTaskStart: 'allDay' }))[1]?.[1]).toBe('Nächster Tag')
  })

  it('zeigt einen schreibgeschützten Eintrag nur an', () => {
    expect(labels(meeting({ isReadOnly: true }))).toEqual([['', 'Anzeigen …']])
  })

  it('bietet das Umwandeln nur an, wenn ein Kalender die andere Art aufnimmt', () => {
    const onlyEvents = context({}, [calendar({ id: 'events', supportsTasks: false })])

    expect(labels(meeting({ calendarId: 'events' }), onlyEvents).map(([label]) => label)).toEqual([
      'Verschieben auf',
      '',
    ])
  })
})

describe('Befehle aus dem Menü', () => {
  it('wandelt um und behält Zeit und Dauer', () => {
    expect(conversionOf(chore(), context())).toEqual({ target: { type: 'event' }, changes: {} })
    expect(conversionOf(meeting(), context())).toEqual({ target: { type: 'task' }, changes: {} })
  })

  it('gibt einer Aufgabe ohne Datum beim Umwandeln den nächsten Tag', () => {
    const loose = chore({ startMs: null, endMs: null })

    expect(conversionOf(loose, context())).toEqual({
      target: { type: 'event' },
      changes: { startMs: at(13), endMs: at(14), isAllDay: true },
    })
  })

  it('zieht beim Umwandeln in einen Kalender um, der die andere Art aufnimmt', () => {
    expect(conversionOf(meeting({ calendarId: 'events' }), context())).toEqual({
      target: { type: 'task', calendarId: 'work' },
      changes: {},
    })
  })

  it('verschiebt den Tag; Uhrzeit und Dauer bleiben', () => {
    expect(shiftOf(meeting(), 'next', context())).toEqual({ startMs: at(13, 9), endMs: at(13, 10) })
    expect(shiftOf(meeting(), 'week', context())).toEqual({ startMs: at(18, 9), endMs: at(18, 10) })
  })

  it('plant eine Aufgabe ohne Datum mit der Standardzeit ein', () => {
    const loose = chore({ startMs: null, endMs: null })

    expect(shiftOf(loose, 'three', context())).toEqual({
      startMs: at(15, 8),
      endMs: at(15, 8, 30),
    })
  })
})
