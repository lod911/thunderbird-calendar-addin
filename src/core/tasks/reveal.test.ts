// K12.15: Die Ansicht des Tabs «Linus-Aufgaben», in der eine verlangte Aufgabe sichtbar ist.
import { describe, expect, it } from 'vitest'
import { calendar, item } from '../../../tests/support/items'
import { t } from '../../../tests/support/texts'
import type { Item } from '../calendar/types'
import { rowKey } from '../store/calendar-store'
import { reveal } from './reveal'
import { buildTable, type TableContext } from './table'
import { setFilter, startView, type TaskView, toggleCollapsed } from './task-view'

/** «Heute» ist Mittwoch, 13. Januar 2027, 09:40 */
const NOW = new Date(2027, 0, 13, 9, 40).getTime()
const day = (offset: number) => new Date(2027, 0, 13 + offset).getTime()
const context: TableContext = {
  nowMs: NOW,
  calendars: [calendar({ id: 'work', name: 'Arbeit' }), calendar({ id: 'home', name: 'Haus' })],
  t,
}
const task = (id: string, title: string, dueMs: number, fields: Partial<Item> = {}): Item =>
  item({ id, type: 'task', title, startMs: dueMs, endMs: dueMs, isAllDay: true, ...fields })

const OFFER = task('offerte', 'Offerte senden', day(1))
const DONE = task('belege', 'Belege prüfen', day(-3), {
  isCompleted: true,
  completedMs: day(-1),
  percentComplete: 100,
})
const HOME = task('garten', 'Garten giessen', day(2), { calendarId: 'home' })
const ALL = [OFFER, DONE, HOME]

/** Die Titel der Zeilen, die die Tabelle in dieser Ansicht wirklich zeigt */
const rowsIn = (view: TaskView) =>
  buildTable(ALL, view, context).rows.flatMap((row) =>
    row.kind === 'task' ? [row.task.title] : [],
  )

describe('Die Ansicht, in der die Aufgabe sichtbar ist', () => {
  it('bleibt, wie sie ist, wenn die Zeile schon dasteht', () => {
    const view = startView()

    const shown = reveal(ALL, view, context, rowKey(OFFER))

    expect(shown).toEqual({ task: OFFER, view, change: 'none' })
    expect(shown?.view).toBe(view)
  })

  it('klappt die Gruppen auf, wenn die Zeile unter einer zugeklappten liegt', () => {
    const view = startView()
    const [group] = buildTable(ALL, view, context).groupPaths.filter((path) =>
      buildTable(ALL, toggleCollapsed(view, path), context).rows.every(
        (row) => row.kind !== 'task' || row.task.id !== 'offerte',
      ),
    )
    const closed = toggleCollapsed(view, group ?? '')
    expect(rowsIn(closed)).not.toContain('Offerte senden')

    const shown = reveal(ALL, closed, context, rowKey(OFFER))

    expect(shown?.change).toBe('opened')
    expect(shown?.view.collapsed).toEqual([])
    expect(rowsIn(shown?.view ?? closed)).toContain('Offerte senden')
    // Sonst bleibt alles: Suche, Filter und die Wahl in der Seitenleiste
    expect(shown?.view.side).toEqual(closed.side)
  })

  it('wechselt auf «Alle Aufgaben», wenn die Wahl in der Seitenleiste die Aufgabe verdeckt', () => {
    const view = startView()
    expect(rowsIn(view)).not.toContain('Belege prüfen')

    const shown = reveal(ALL, view, context, rowKey(DONE))

    expect(shown?.change).toBe('cleared')
    expect(shown?.view.side.view).toBe('all')
    expect(rowsIn(shown?.view ?? view)).toContain('Belege prüfen')
  })

  it('leert Suche, Spaltenfilter und die Filter der Seitenleiste, wenn sie die Aufgabe verdecken', () => {
    const start = startView()
    const narrow: TaskView = {
      ...setFilter(start, 'title', 'garten'),
      search: 'giessen',
      side: { ...start.side, hiddenCalendarIds: ['work'] },
    }
    expect(rowsIn(narrow)).toEqual(['Garten giessen'])

    const shown = reveal(ALL, narrow, context, rowKey(OFFER))

    expect(shown?.change).toBe('cleared')
    expect(shown?.view.search).toBe('')
    expect(shown?.view.filter).toEqual({})
    expect(shown?.view.side.hiddenCalendarIds).toEqual([])
    expect(rowsIn(shown?.view ?? narrow)).toContain('Offerte senden')
    // Spalten, Sortierung und Gruppierung gehören dem User: Sie bleiben
    expect(shown?.view.columns).toEqual(narrow.columns)
    expect(shown?.view.sort).toEqual(narrow.sort)
    expect(shown?.view.group).toEqual(narrow.group)
  })

  it('kennt eine Aufgabe nicht, die nicht im Bestand ist', () => {
    expect(
      reveal(ALL, startView(), context, rowKey({ calendarId: 'work', id: 'fehlt' })),
    ).toBeNull()
  })
})
