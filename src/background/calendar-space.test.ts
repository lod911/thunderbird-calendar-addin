import { describe, expect, it } from 'vitest'
import {
  CALENDAR_PAGE,
  CALENDAR_SPACE,
  ensureCalendarSpace,
  ensureTasksSpace,
  type SpacesApi,
  TASKS_PAGE,
  TASKS_SPACE,
} from './calendar-space'

function fakeSpaces(existing: { id: number }[] = []) {
  const created: unknown[][] = []
  const queries: unknown[] = []
  const spaces: SpacesApi = {
    query: async (info) => {
      queries.push(info)
      return existing
    },
    create: async (...args) => {
      created.push(args)
      return { id: 7 }
    },
  }
  return { spaces, created, queries }
}

describe('Knopf in der Bereichsleiste', () => {
  it('legt den Knopf an, der den Kalender-Tab öffnet', async () => {
    const { spaces, created } = fakeSpaces()

    expect(await ensureCalendarSpace(spaces, 'Linus-Kalender')).toBe(7)

    expect(created).toEqual([
      [CALENDAR_SPACE, CALENDAR_PAGE, { title: 'Linus-Kalender', defaultIcons: 'assets/icon.svg' }],
    ])
  })

  it('legt keinen zweiten Knopf an, wenn es den eigenen schon gibt', async () => {
    const { spaces, created, queries } = fakeSpaces([{ id: 3 }])

    expect(await ensureCalendarSpace(spaces, 'Linus-Kalender')).toBe(3)

    expect(created).toEqual([])
    expect(queries).toEqual([{ name: CALENDAR_SPACE, isSelfOwned: true }])
  })

  it('legt den Knopf an, der den Tab «Linus-Aufgaben» öffnet, mit eigener Seite und eigenem Symbol', async () => {
    const { spaces, created } = fakeSpaces()

    expect(await ensureTasksSpace(spaces, 'Linus-Aufgaben')).toBe(7)

    expect(TASKS_SPACE).toBe('linus_aufgaben')
    expect(TASKS_PAGE).toBe('calendar/tasks.html')
    expect(created).toEqual([
      [TASKS_SPACE, TASKS_PAGE, { title: 'Linus-Aufgaben', defaultIcons: 'assets/tasks.svg' }],
    ])
  })

  it('legt den Knopf der Aufgaben kein zweites Mal an', async () => {
    const { spaces, created, queries } = fakeSpaces([{ id: 4 }])

    expect(await ensureTasksSpace(spaces, 'Linus-Aufgaben')).toBe(4)

    expect(created).toEqual([])
    expect(queries).toEqual([{ name: TASKS_SPACE, isSelfOwned: true }])
  })
})
