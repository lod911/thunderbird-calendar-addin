import { describe, expect, it } from 'vitest'
import {
  clearFilters,
  effective,
  hasFilter,
  hasOrder,
  moveColumn,
  parseTaskView,
  resetOrder,
  resetView,
  setFilter,
  setWidth,
  sortBy,
  startView,
  toggleCollapsed,
  toggleGroup,
  toggleSort,
  toggleVisible,
  visibleColumns,
} from './task-view'

describe('Ansicht der Aufgaben: Start', () => {
  it('beginnt mit den offenen Aufgaben, gruppiert und sortiert nach Fälligkeit', () => {
    const view = startView()

    expect(view.side.view).toBe('open')
    expect(view.sort).toEqual([{ id: 'due', desc: false }])
    expect(view.group).toEqual(['due'])
    expect(view.mode).toBe('full')
    expect(view.sideOpen).toBe(true)
    expect(visibleColumns(view)).toEqual([
      'title',
      'due',
      'calendar',
      'status',
      'percent',
      'repeat',
      'waiting',
      'modified',
    ])
  })
})

describe('Ansicht der Aufgaben: sortieren', () => {
  it('dreht beim zweiten Klick und hebt beim dritten auf', () => {
    const once = toggleSort({ ...startView(), sort: [] }, 'title', false)
    const twice = toggleSort(once, 'title', false)
    const third = toggleSort(twice, 'title', false)

    expect(once.sort).toEqual([{ id: 'title', desc: false }])
    expect(twice.sort).toEqual([{ id: 'title', desc: true }])
    expect(third.sort).toEqual([])
  })

  it('ersetzt mit einem Klick auf eine andere Spalte die Sortierung', () => {
    expect(toggleSort(startView(), 'title', false).sort).toEqual([{ id: 'title', desc: false }])
  })

  it('nimmt mit Umschalt eine weitere Spalte dazu, dreht sie und nimmt sie wieder weg', () => {
    const added = toggleSort(startView(), 'title', true)
    const turned = toggleSort(added, 'title', true)
    const removed = toggleSort(turned, 'title', true)

    expect(added.sort).toEqual([
      { id: 'due', desc: false },
      { id: 'title', desc: false },
    ])
    expect(turned.sort[1]).toEqual({ id: 'title', desc: true })
    expect(removed.sort).toEqual([{ id: 'due', desc: false }])
  })

  it('sortiert aus dem Spaltenmenü fest auf- oder absteigend', () => {
    expect(sortBy(startView(), 'calendar', true).sort).toEqual([{ id: 'calendar', desc: true }])
  })
})

describe('Ansicht der Aufgaben: gruppieren und Spalten', () => {
  it('gruppiert nach einer weiteren Spalte und klappt dabei alles auf', () => {
    const view = toggleGroup({ ...startView(), collapsed: ['due:overdue'] }, 'calendar')

    expect(view.group).toEqual(['due', 'calendar'])
    expect(view.collapsed).toEqual([])
    expect(toggleGroup(view, 'due').group).toEqual(['calendar'])
  })

  it('klappt eine Gruppe zu und wieder auf', () => {
    const closed = toggleCollapsed(startView(), 'due:today')

    expect(closed.collapsed).toEqual(['due:today'])
    expect(toggleCollapsed(closed, 'due:today').collapsed).toEqual([])
  })

  it('blendet eine Spalte aus; sie filtert, sortiert und gruppiert dann nicht mehr', () => {
    const view = toggleVisible(setFilter(startView(), 'due', '13.01'), 'due')

    expect(visibleColumns(view)).not.toContain('due')
    expect(view.filter).toEqual({})
    expect(view.sort).toEqual([])
    expect(view.group).toEqual([])
  })

  it('lässt die letzte sichtbare Spalte stehen', () => {
    let view = startView()
    for (const id of visibleColumns(view).slice(1)) view = toggleVisible(view, id)

    expect(toggleVisible(view, 'title')).toBe(view)
  })

  it('verschiebt eine Spalte an eine Stelle', () => {
    const view = moveColumn(startView(), 'modified', 0)

    expect(view.columns[0]?.id).toBe('modified')
    expect(view.columns[1]?.id).toBe('title')
    expect(moveColumn(view, 'modified', 99).columns.at(-1)?.id).toBe('modified')
  })

  it('merkt eine gezogene Breite, mindestens 50 Pixel; `null` ist die Standardbreite', () => {
    const view = setWidth(startView(), 'title', 20)

    expect(view.columns.find((column) => column.id === 'title')?.width).toBe(50)
    expect(setWidth(view, 'title', null).columns.find((c) => c.id === 'title')?.width).toBeNull()
  })
})

describe('Ansicht der Aufgaben: Filter', () => {
  it('ein leerer Spaltenfilter fällt weg', () => {
    const view = setFilter(startView(), 'title', 'Offerte')

    expect(view.filter).toEqual({ title: 'Offerte' })
    expect(setFilter(view, 'title', '  ').filter).toEqual({})
  })

  it('erkennt Suche, Spaltenfilter und die Wahl in der Seitenleiste als Filter', () => {
    const start = startView()

    expect(hasFilter(start)).toBe(false)
    expect(hasFilter({ ...start, search: 'x' })).toBe(true)
    expect(hasFilter(setFilter(start, 'title', 'x'))).toBe(true)
    expect(hasFilter({ ...start, side: { ...start.side, hiddenCalendarIds: ['a'] } })).toBe(true)
    expect(hasFilter({ ...start, side: { ...start.side, from: '2027-01-14' } })).toBe(true)
    expect(hasFilter({ ...start, side: { ...start.side, flags: ['mail'] } })).toBe(true)
    // Die Ansicht selbst ist kein Filter
    expect(hasFilter({ ...start, side: { ...start.side, view: 'done' } })).toBe(false)
  })

  it('«Nur Filter zurücksetzen» lässt Ansicht, Sortierung und Spalten stehen', () => {
    const start = startView()
    const view = clearFilters({
      ...setFilter(start, 'title', 'x'),
      search: 'y',
      side: { view: 'late', hiddenCalendarIds: ['a'], from: '2027-01-01', to: '', flags: ['mail'] },
    })

    expect(view.filter).toEqual({})
    expect(view.search).toBe('')
    expect(view.side).toEqual({ ...start.side, view: 'late' })
    expect(view.sort).toEqual(start.sort)
  })

  it('«Ansicht zurücksetzen» behält nur die gewählte Ansicht und die Seitenleiste', () => {
    const changed = {
      ...toggleVisible(startView(), 'status'),
      sideOpen: false,
      side: { ...startView().side, view: 'done' as const, flags: ['repeat' as const] },
    }

    expect(resetView(changed)).toEqual({
      ...startView(),
      sideOpen: false,
      side: { ...startView().side, view: 'done' },
    })
  })

  it('«Nur Gruppierung und Sortierung zurücksetzen» leert beides', () => {
    const view = resetOrder(startView())

    expect(view.sort).toEqual([])
    expect(view.group).toEqual([])
    expect(hasOrder(view)).toBe(false)
    expect(hasOrder(startView())).toBe(true)
  })

  it('in der einfachen Ansicht ruhen Spaltenfilter und Gruppierung, bleiben aber gemerkt', () => {
    const view = { ...setFilter(startView(), 'title', 'x'), mode: 'simple' as const }

    expect(effective(view).filter).toEqual({})
    expect(effective(view).group).toEqual([])
    expect(effective(view).sort).toEqual(view.sort)
    expect(view.filter).toEqual({ title: 'x' })
    expect(effective(startView())).toEqual(startView())
  })
})

describe('Ansicht der Aufgaben: gemerkter Stand', () => {
  it('liest zurück, was gespeichert wurde', () => {
    const view = setWidth(toggleGroup(startView(), 'calendar'), 'title', 300)

    expect(parseTaskView(JSON.parse(JSON.stringify(view)))).toEqual(view)
  })

  it('fällt bei Unlesbarem auf den Start zurück', () => {
    expect(parseTaskView(null)).toEqual(startView())
    expect(parseTaskView('x')).toEqual(startView())
    expect(parseTaskView({ columns: [{ id: 'title' }] })).toEqual(startView())
  })

  it('wirft Unbekanntes aus einem gespeicherten Stand', () => {
    const stored = {
      ...startView(),
      mode: 'riesig',
      sort: [{ id: 'gibtsnicht', desc: false }, { id: 'title', desc: 1 }, { id: 'due' }],
      group: ['calendar', 'x'],
      filter: { title: 'a', x: 'b', due: 5 },
      search: 7,
      collapsed: ['due:today', 3],
      side: {
        view: 'unbekannt',
        hiddenCalendarIds: ['a', 4],
        from: '14.1.',
        to: '2027-01-20',
        flags: ['mail', 'x'],
      },
      sideOpen: 'ja',
    }

    const view = parseTaskView(stored)

    expect(view.mode).toBe('full')
    expect(view.sort).toEqual([
      { id: 'title', desc: true },
      { id: 'due', desc: false },
    ])
    expect(view.group).toEqual(['calendar'])
    expect(view.filter).toEqual({ title: 'a' })
    expect(view.search).toBe('')
    expect(view.collapsed).toEqual(['due:today'])
    expect(view.side).toEqual({
      view: 'open',
      hiddenCalendarIds: ['a'],
      from: '',
      to: '2027-01-20',
      flags: ['mail'],
    })
    expect(view.sideOpen).toBe(true)
  })

  it('ergänzt Spalten, die eine neuere Version mitbringt, und behält die Reihenfolge', () => {
    const stored = {
      ...startView(),
      columns: [
        { id: 'due', visible: true, width: 200 },
        { id: 'title', visible: false, width: null },
      ],
    }

    const view = parseTaskView(stored)

    expect(view.columns.slice(0, 2)).toEqual(stored.columns)
    expect(view.columns).toHaveLength(startView().columns.length)
    expect(view.columns.find((column) => column.id === 'calendar')?.visible).toBe(true)
  })
})
