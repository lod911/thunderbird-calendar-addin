// Zwei Seiten sprechen über den echten Kanal miteinander, hier in derselben Laufzeit.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LinusTab } from '../core/commands/commands'
import type { BegunEntry, TabState } from '../core/panel/other-tab'
import { type OtherTab, otherTab } from './other-tab'

interface Side {
  link: OtherTab
  begun: BegunEntry[]
  heard: { state: TabState; isAnswer: boolean }[]
  shown: string[]
}

let sides: Side[]
let calls: unknown[][]
let failures: unknown[]

function side(tab: LinusTab, begun: BegunEntry[] = []): Side {
  const link = otherTab(tab, (error) => void failures.push(error))
  const made: Side = { link, begun, heard: [], shown: [] }
  link.connect({
    begun: () => made.begun,
    show: (operation) => void made.shown.push(operation),
    heard: (state, isAnswer) => void made.heard.push({ state, isAnswer }),
  })
  sides.push(made)
  return made
}
const letter = { operation: 'brief', text: '«Brief» ist offen' }
const operations = ({ heard }: Side) =>
  heard.map(({ state, isAnswer }) => [state.begun.map((entry) => entry.operation), isAnswer])
/** Lässt dem Kanal Zeit, auch für das, was nicht ankommen soll */
const quiet = () => new Promise((resolve) => setTimeout(resolve, 40))

beforeEach(() => {
  sides = []
  calls = []
  failures = []
  vi.stubGlobal('messenger', {
    tabs: {
      getCurrent: async () => ({ id: 7, windowId: 3 }),
      update: async (...args: unknown[]) => void calls.push(['tab', ...args]),
    },
    windows: { update: async (...args: unknown[]) => void calls.push(['window', ...args]) },
  })
})
afterEach(() => {
  for (const { link } of sides) link.leave()
  vi.unstubAllGlobals()
})

describe('Kanal zur anderen Lasche', () => {
  it('beantwortet die Frage nach Angefangenem, und nur dem Fragenden als Antwort', async () => {
    const calendar = side('calendar')
    const second = side('calendar')
    side('tasks', [letter])

    calendar.link.ask()
    await vi.waitFor(() => expect(calendar.heard).toHaveLength(1))
    await quiet()

    expect(calendar.heard[0]).toMatchObject({
      state: { tab: 'tasks', begun: [letter] },
      isAnswer: true,
    })
    expect(operations(second)).toEqual([])
  })

  it('meldet eine Änderung von sich aus, aber nicht als Antwort und nicht zweimal', async () => {
    const calendar = side('calendar')
    const tasks = side('tasks', [letter])

    tasks.link.changed()
    tasks.link.changed()
    tasks.begun = []
    tasks.link.changed()
    await quiet()

    expect(operations(calendar)).toEqual([
      [['brief'], false],
      [[], false],
    ])
  })

  it('hört nicht auf eine Seite derselben Lasche', async () => {
    const calendar = side('calendar')
    const second = side('calendar', [letter])

    second.link.changed()
    calendar.link.ask()
    await quiet()

    expect(calendar.heard).toEqual([])
  })

  it('meldet sich ab, wenn die Seite verschwindet', async () => {
    const calendar = side('calendar')
    const tasks = side('tasks', [letter])
    tasks.link.changed()

    tasks.link.leave()
    calendar.link.ask()
    await quiet()

    expect(operations(calendar)).toEqual([
      [['brief'], false],
      [[], false],
    ])
  })

  it('holt die andere Seite nach vorn und zeigt dort den Eintrag', async () => {
    const calendar = side('calendar')
    const tasks = side('tasks', [letter])
    calendar.link.ask()
    await vi.waitFor(() => expect(calendar.heard).toHaveLength(1))
    const page = calendar.heard[0]?.state.page ?? ''

    calendar.link.bringBack({ page, operation: 'brief' })
    await vi.waitFor(() => expect(calls).toHaveLength(2))

    expect(tasks.shown).toEqual(['brief'])
    expect(calls).toEqual([
      ['tab', 7, { active: true }],
      ['window', 3, { focused: true }],
    ])
    expect(calendar.shown).toEqual([])
  })

  it('protokolliert, wenn die Seite nicht nach vorn kommt', async () => {
    const error = new Error('Kein Tab')
    messenger.tabs.getCurrent = () => Promise.reject(error)
    const calendar = side('calendar')
    side('tasks', [letter])
    calendar.link.ask()
    await vi.waitFor(() => expect(calendar.heard).toHaveLength(1))

    calendar.link.bringBack({ page: calendar.heard[0]?.state.page ?? '', operation: 'brief' })

    await vi.waitFor(() => expect(failures).toEqual([error]))
  })

  describe('wenn die Frist läuft', () => {
    beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }))
    afterEach(() => void vi.useRealTimers())

    it('gilt eine Seite, die nicht antwortet, als geschlossen', () => {
      const calendar = side('calendar')

      calendar.link.bringBack({ page: 'weg', operation: 'brief' })
      expect(calendar.heard).toEqual([])
      vi.advanceTimersByTime(2000)

      expect(calendar.heard).toEqual([
        { state: { page: 'weg', tab: 'tasks', begun: [] }, isAnswer: false },
      ])
    })

    it('gilt eine Seite, die geantwortet hat, weiter als offen', async () => {
      const calendar = side('calendar')
      side('tasks', [letter])
      calendar.link.ask()
      await vi.waitFor(() => expect(calendar.heard).toHaveLength(1))

      calendar.link.bringBack({ page: calendar.heard[0]?.state.page ?? '', operation: 'brief' })
      await vi.waitFor(() => expect(vi.getTimerCount()).toBe(0))
      vi.advanceTimersByTime(2000)

      expect(calendar.heard).toHaveLength(1)
    })
  })
})
