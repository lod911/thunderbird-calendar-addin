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
  /** So oft hat eine Seite auf «Zurückholen» nicht geantwortet */
  unanswered: number
}

let sides: Side[]
let calls: unknown[][]
let failures: unknown[]

function side(tab: LinusTab, begun: BegunEntry[] = []): Side {
  const link = otherTab(tab, (error) => void failures.push(error))
  const made: Side = { link, begun, heard: [], shown: [], unanswered: 0 }
  link.connect({
    unanswered: () => {
      made.unanswered += 1
    },
    begun: () => made.begun,
    show: (operation) => void made.shown.push(operation),
    heard: (state, isAnswer) => void made.heard.push({ state, isAnswer }),
  })
  sides.push(made)
  return made
}
const letter = { operation: 'brief', text: '«Brief» ist offen', isSaving: false }
const report = { operation: 'bericht', text: '«Bericht» ist offen', isSaving: false }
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

  it('bittet von zwei Seiten der anderen Lasche genau die mit dem Eintrag', async () => {
    const calendar = side('calendar')
    const first = side('tasks', [letter])
    const second = side('tasks', [report])
    calendar.link.ask()
    await vi.waitFor(() => expect(calendar.heard).toHaveLength(2))
    const from = calendar.heard.find(({ state }) => state.begun[0]?.operation === 'bericht')

    calendar.link.bringBack({ page: from?.state.page ?? '', operation: 'bericht' })
    await vi.waitFor(() => expect(calls).toHaveLength(2))
    await quiet()

    expect(second.shown).toEqual(['bericht'])
    expect(first.shown).toEqual([])
    // Nur eine Seite kommt nach vorn
    expect(calls).toHaveLength(2)
  })

  it.each([
    ['kein Objekt', 'ask'],
    ['nichts', null],
    ['ohne Absender', { kind: 'ask', tab: 'tasks' }],
    ['aus einer unbekannten Lasche', { kind: 'ask', from: 'x', tab: 'mail' }],
    ['unbekannte Art', { kind: 'neu', from: 'x', tab: 'tasks' }],
    ['ein Stand ohne Einträge', { kind: 'begun', from: 'x', tab: 'tasks', to: null }],
    [
      'ein Eintrag ohne Text',
      { kind: 'begun', from: 'x', tab: 'tasks', to: null, begun: [{ operation: 'brief' }] },
    ],
    ['ein leerer Eintrag', { kind: 'begun', from: 'x', tab: 'tasks', to: null, begun: [null] }],
    ['ein Stand ohne Empfänger', { kind: 'begun', from: 'x', tab: 'tasks', begun: [letter] }],
    ['ein Wunsch ohne Empfänger', { kind: 'show', from: 'x', tab: 'tasks', operation: 'brief' }],
  ])('übergeht, was es nicht versteht: %s', async (_, message) => {
    const calendar = side('calendar', [letter])
    const answers: unknown[] = []
    const uncaught: unknown[] = []
    const note = (error: unknown) => void uncaught.push(error)
    process.on('uncaughtException', note)
    const stranger = new BroadcastChannel('linus-kalender-angefangen')
    stranger.onmessage = ({ data }) => void answers.push(data)

    stranger.postMessage(message)
    await quiet()
    stranger.close()
    process.off('uncaughtException', note)

    expect(uncaught).toEqual([])
    expect(answers).toEqual([])
    expect(calendar.heard).toEqual([])
    expect(calendar.shown).toEqual([])
    expect(calls).toEqual([])
  })

  it('übergeht einen Wunsch ohne Kennung des Eintrags', async () => {
    const calendar = side('calendar')
    const tasks = side('tasks', [letter])
    calendar.link.ask()
    await vi.waitFor(() => expect(calendar.heard).toHaveLength(1))
    const stranger = new BroadcastChannel('linus-kalender-angefangen')

    stranger.postMessage({
      kind: 'show',
      from: 'x',
      tab: 'calendar',
      to: calendar.heard[0]?.state.page,
    })
    await quiet()
    stranger.close()

    expect(tasks.shown).toEqual([])
    expect(calls).toEqual([])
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

    it('sagt es, wenn die Seite nicht antwortet, und lässt ihren Stand gelten', () => {
      const calendar = side('calendar')

      calendar.link.bringBack({ page: 'weg', operation: 'brief' })
      expect(calendar.unanswered).toBe(0)
      vi.advanceTimersByTime(2000)

      expect(calendar.unanswered).toBe(1)
      expect(calendar.heard).toEqual([])
    })

    it('sagt nichts, wenn die Seite geantwortet hat', async () => {
      const calendar = side('calendar')
      side('tasks', [letter])
      calendar.link.ask()
      await vi.waitFor(() => expect(calendar.heard).toHaveLength(1))

      calendar.link.bringBack({ page: calendar.heard[0]?.state.page ?? '', operation: 'brief' })
      await vi.waitFor(() => expect(vi.getTimerCount()).toBe(0))
      vi.advanceTimersByTime(2000)

      expect(calendar.unanswered).toBe(0)
      expect(calendar.heard).toHaveLength(1)
    })
  })
})
