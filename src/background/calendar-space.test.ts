import { describe, expect, it } from 'vitest'
import {
  CALENDAR_PAGE,
  CALENDAR_SPACE,
  createSpaceButtons,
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

/** Zwei Knöpfe, deren Anlegen so oft scheitert wie angegeben */
function fakeButtons(failures: { calendar?: number; tasks?: number } = {}) {
  const left = { calendar: 0, tasks: 0, ...failures }
  const log: string[] = []
  const warnings: unknown[] = []
  const create = (name: 'calendar' | 'tasks', id: number) => async () => {
    log.push(name)
    if (left[name]-- > 0) throw new Error(`kein Knopf ${name}`)
    return id
  }
  const buttons = createSpaceButtons({
    createCalendar: create('calendar', 7),
    createTasks: create('tasks', 8),
    warn: (error) => void warnings.push(error),
  })
  return { buttons, log, warnings }
}

describe('Beide Knöpfe der Bereichsleiste', () => {
  it('legt sie der Reihe nach an, und jeden nur einmal', async () => {
    const { buttons, log } = fakeButtons()

    await buttons.ready()
    await buttons.ready()

    expect(log).toEqual(['calendar', 'tasks'])
    expect(await buttons.calendar()).toBe(7)
    expect(await buttons.tasks()).toBe(8)
  })

  it('versucht es beim nächsten Wunsch neu, wenn das Anlegen scheiterte', async () => {
    const { buttons, log } = fakeButtons({ calendar: 1 })

    await expect(buttons.ready()).rejects.toThrow('kein Knopf calendar')
    await buttons.ready()

    expect(log).toEqual(['calendar', 'calendar', 'tasks'])
  })

  it('lässt den Kalender öffnen, wenn nur «Linus-Aufgaben» fehlt, und meldet es einmal', async () => {
    const { buttons, log, warnings } = fakeButtons({ tasks: 2 })

    await buttons.ready()
    await buttons.ready()
    await buttons.ready()

    expect(log).toEqual(['calendar', 'tasks', 'tasks', 'tasks'])
    expect(warnings).toEqual([new Error('kein Knopf tasks')])
  })
})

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
