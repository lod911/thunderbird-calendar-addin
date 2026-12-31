import { describe, expect, it } from 'vitest'
import { applyTakeover, followRequest, type TakeoverApi } from './takeover'

function fakeApi(result = { isTakenOver: true, missing: [] as string[], total: 15 }) {
  const log: unknown[][] = []
  const note =
    (name: string) =>
    async (...args: unknown[]) => {
      log.push([name, ...args])
    }
  const api: TakeoverApi = {
    takeOver: async () => {
      log.push(['takeOver'])
      return result
    },
    release: note('release'),
    spacesReady: async () => {},
    openTab: note('openTab'),
    openTasksTab: note('openTasksTab'),
    oldTasksTab: async () => 'plan',
    runInTab: note('runInTab'),
    showItem: note('showItem'),
    openMailWindow: note('openMailWindow'),
    remember: note('remember'),
    warn: (...args) => void log.push(['warn', ...args]),
  }
  return { api, log }
}

describe('Ein Wunsch an den alten Kalender im Hintergrund (V180)', () => {
  it('holt für den alten Kalender-Tab den Kalender-Tab nach vorn', async () => {
    const { api, log } = fakeApi()

    await followRequest(api, { kind: 'calendarTab', isBackground: false, windowId: 3 })

    expect(log).toEqual([['openTab', 3, false]])
  })

  it.each([
    ['den Kalender-Tab', { kind: 'calendarTab', isBackground: false, windowId: 3 }, 'plan'],
    ['den Tab «Linus-Aufgaben»', { kind: 'tasksTab', isBackground: false, windowId: 3 }, 'tasks'],
    ['einen Befehl', { kind: 'newItem', type: 'event', windowId: 3 }, 'plan'],
    [
      'einen Eintrag',
      { kind: 'openItem', type: 'event', calendarId: 'work', id: 'sitzung', windowId: 3 },
      'plan',
    ],
  ] as const)(
    'wartet beim Start für %s, bis die Knöpfe der Bereichsleiste stehen',
    async (_name, request, target) => {
      const { api, log } = fakeApi()
      let finish = () => {}
      api.oldTasksTab = async () => target
      api.spacesReady = () => new Promise<void>((resolve) => (finish = resolve))

      const following = followRequest(api, request)
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(log).toEqual([])

      finish()
      await following
      expect(log).toHaveLength(1)
    },
  )

  it('öffnet das Fenster bei der Mail, ohne auf die Knöpfe zu warten', async () => {
    const { api, log } = fakeApi()
    api.spacesReady = () => new Promise(() => {})

    void followRequest(api, { kind: 'fromMail', type: 'task', messageId: 42, windowId: 3 })
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(log).toEqual([['openMailWindow', { messageId: 42, type: 'task' }]])
  })

  it('vermerkt einen Wunsch, wenn die Knöpfe nicht entstehen', async () => {
    const { api, log } = fakeApi()
    const failure = new Error('kein Knopf')
    api.spacesReady = () => Promise.reject(failure)

    await followRequest(api, { kind: 'calendarTab', isBackground: false, windowId: 3 })

    expect(log).toEqual([['warn', 'Wunsch an den alten Kalender nicht erfüllt', failure]])
  })

  it('öffnet ihn für einen wiederhergestellten alten Tab im Hintergrund', async () => {
    const { api, log } = fakeApi()

    await followRequest(api, { kind: 'tasksTab', isBackground: true, windowId: 3 })

    expect(log).toEqual([['openTab', 3, true]])
  })

  it('lässt den Kalender-Tab ausführen, was Feld oder Aufgabenliste zeigt', async () => {
    const { api, log } = fakeApi()

    await followRequest(api, { kind: 'tasksTab', isBackground: false, windowId: 3 })
    await followRequest(api, { kind: 'newItem', type: 'event', windowId: 4 })

    expect(log).toEqual([
      ['runInTab', { kind: 'tasks' }, 3],
      ['runInTab', { kind: 'new', type: 'event' }, 4],
    ])
  })

  it('führt den alten Aufgaben-Tab in den Tab «Linus-Aufgaben», wenn es so eingestellt ist (K12.7)', async () => {
    const { api, log } = fakeApi()
    api.oldTasksTab = async () => 'tasks'

    await followRequest(api, { kind: 'tasksTab', isBackground: false, windowId: 3 })
    await followRequest(api, { kind: 'tasksTab', isBackground: true, windowId: 4 })
    await followRequest(api, { kind: 'calendarTab', isBackground: false, windowId: 5 })

    expect(log).toEqual([
      ['openTasksTab', 3, false],
      ['openTasksTab', 4, true],
      ['openTab', 5, false],
    ])
  })

  it('führt in den Bereich Planen, wenn sich die Einstellung nicht lesen lässt', async () => {
    const { api, log } = fakeApi()
    api.oldTasksTab = async () => {
      throw new Error('Speicher nicht lesbar')
    }

    await followRequest(api, { kind: 'tasksTab', isBackground: false, windowId: 3 })

    expect(log).toEqual([['runInTab', { kind: 'tasks' }, 3]])
  })

  it('zeigt einen Eintrag mit offenem Feld', async () => {
    const { api, log } = fakeApi()

    await followRequest(api, {
      kind: 'openItem',
      type: 'event',
      calendarId: 'work',
      id: 'sitzung',
      recurrenceId: null,
      startMs: 1000,
      windowId: 3,
    })

    expect(log).toEqual([
      ['showItem', { calendarId: 'work', id: 'sitzung', recurrenceId: null }, 1000, 3],
    ])
  })

  it('öffnet für «Umwandeln in» das Fenster bei der Mail in der gewählten Art', async () => {
    const { api, log } = fakeApi()

    await followRequest(api, { kind: 'fromMail', type: 'task', messageId: 42, windowId: 3 })

    expect(log).toEqual([['openMailWindow', { messageId: 42, type: 'task' }]])
  })

  it('holt bei Unbekanntem den Kalender-Tab nach vorn und vermerkt es', async () => {
    const { api, log } = fakeApi()
    const request = { kind: 'drucken', windowId: 3 }

    await followRequest(api, request)

    expect(log).toEqual([
      ['warn', 'Unbekannter Wunsch an den alten Kalender', request],
      ['openTab', 3, false],
    ])
  })

  it('scheitert nicht, wenn sich der Ort nicht öffnen lässt', async () => {
    const { api, log } = fakeApi()
    const error = new Error('kein Fenster')
    api.openTab = async () => {
      throw error
    }

    await followRequest(api, { kind: 'calendarTab', windowId: 3 })

    expect(log).toEqual([['warn', 'Wunsch an den alten Kalender nicht erfüllt', error]])
  })
})

describe('Übernahme ein- und ausschalten (V182)', () => {
  it('übernimmt und merkt sich für den Kalender-Tab, dass es gelang', async () => {
    const { api, log } = fakeApi()
    const state = { isTakenOver: true, missing: [], total: 15 }

    expect(await applyTakeover(api, true)).toEqual(state)

    expect(log).toEqual([['takeOver'], ['remember', state]])
  })

  it('merkt sich, welche Stellen fehlen, wenn die Selbstprüfung scheitert (V81)', async () => {
    const state = { isTakenOver: false, missing: ['tab:tasks', '#tasksButton'], total: 15 }
    const { api, log } = fakeApi(state)

    expect(await applyTakeover(api, true)).toEqual(state)

    expect(log).toEqual([['takeOver'], ['remember', state]])
  })

  it('gibt alles zurück, wenn der User das Alte wieder einblendet', async () => {
    const { api, log } = fakeApi()
    const state = { isTakenOver: false, missing: [], total: 0 }

    expect(await applyTakeover(api, false)).toEqual(state)

    expect(log).toEqual([['release'], ['remember', state]])
  })

  it('gilt als nicht übernommen, wenn Thunderbird die Übernahme abweist', async () => {
    const { api, log } = fakeApi()
    api.takeOver = async () => {
      throw new Error('kein Hauptfenster')
    }
    const state = { isTakenOver: false, missing: ['kein Hauptfenster'], total: 0 }

    expect(await applyTakeover(api, true)).toEqual(state)

    expect(log.at(-1)).toEqual(['remember', state])
  })
})
