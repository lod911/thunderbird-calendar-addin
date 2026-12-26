import { describe, expect, it } from 'vitest'
import { parseCommandsRequest } from '../core/commands/request'
import {
  COMMANDS_WINDOW,
  type CommandsApi,
  isCommandsMenu,
  openCommandsWindow,
  runShortcut,
} from './commands'

const CALENDAR_SPACE_ID = 12
const TASKS_SPACE_ID = 13

function fakeApi({ target = 42 as number | null, remembered = null as number | null } = {}) {
  const log: unknown[][] = []
  const api: CommandsApi = {
    targetMessage: async (tabId) => {
      log.push(['targetMessage', tabId])
      return target
    },
    calendarSpace: async () => CALENDAR_SPACE_ID,
    askCalendarTab: async (command) => void log.push(['askCalendarTab', command]),
    tasksSpace: async () => TASKS_SPACE_ID,
    askTasksTab: async (request) => void log.push(['askTasksTab', request]),
    now: () => 5000,
    openWindow: async (options) => {
      log.push(['openWindow', options])
      return 9
    },
    closeWindow: async (windowId) => void log.push(['closeWindow', windowId]),
    rememberedWindow: async () => remembered,
    rememberWindow: async (windowId) => void log.push(['rememberWindow', windowId]),
  }
  const opened = () => {
    const call = log.find(([name]) => name === 'openWindow') as
      | [string, { url: string }]
      | undefined
    return call ? call[1] : null
  }
  const request = () => {
    const url = opened()?.url ?? ''
    return parseCommandsRequest(url.slice(url.indexOf('?')))
  }
  return { api, log, opened, request }
}

describe('Befehlsmenü im kleinen Fenster (V166)', () => {
  it('öffnet das Fenster mit dem Befehlsmenü zur Mail', async () => {
    const { api, log, opened, request } = fakeApi()

    await openCommandsWindow(api, 42)

    expect(opened()).toMatchObject({ type: 'popup', ...COMMANDS_WINDOW })
    expect(opened()?.url.startsWith('calendar/calendar.html?')).toBe(true)
    expect(request()).toEqual({ messageId: 42 })
    expect(log.at(-1)).toEqual(['rememberWindow', 9])
  })

  it('öffnet es auch ohne Mail', async () => {
    const { api, request } = fakeApi()

    await openCommandsWindow(api, null)

    expect(request()).toEqual({ messageId: null })
  })

  it('schliesst ein früheres Fenster bei der Mail: Es gibt höchstens eines', async () => {
    const { api, log } = fakeApi({ remembered: 5 })

    await openCommandsWindow(api, 42)

    expect(log.map(([name]) => name)).toEqual(['closeWindow', 'openWindow', 'rememberWindow'])
  })

  it('erkennt die Zeile «Befehle …» im Menü des Knopfs', () => {
    expect(isCommandsMenu('mail-commands')).toBe(true)
    expect(isCommandsMenu('mail-task')).toBe(false)
    expect(isCommandsMenu(3)).toBe(false)
  })
})

describe('Kürzel Ctrl+Shift+P im Hauptfenster (V166, V167)', () => {
  it.each(['mail', 'messageDisplay'])(
    'öffnet im Tab der Art «%s» das Fenster zur Mail',
    async (type) => {
      const { api, log, request } = fakeApi()

      await runShortcut(api, { id: 3, type, spaceId: 1 })

      expect(log[0]).toEqual(['targetMessage', 3])
      expect(request()).toEqual({ messageId: 42 })
    },
  )

  it('öffnet es ohne Mail, wenn keine oder mehrere gewählt sind: «Nichts gewählt»', async () => {
    const { api, request } = fakeApi({ target: null })

    await runShortcut(api, { id: 3, type: 'mail', spaceId: 1 })

    expect(request()).toEqual({ messageId: null })
  })

  it('bittet im Kalender-Tab die Seite, ihr Befehlsmenü zu öffnen', async () => {
    const { api, log } = fakeApi()

    await runShortcut(api, { id: 8, type: 'content', spaceId: CALENDAR_SPACE_ID })

    expect(log).toEqual([['askCalendarTab', { run: { kind: 'open' }, at: 5000 }]])
  })

  it('bittet im Tab «Linus-Aufgaben» dessen Seite, ihr Befehlsmenü zu öffnen (K12.9)', async () => {
    const { api, log } = fakeApi()

    await runShortcut(api, { id: 9, type: 'content', spaceId: TASKS_SPACE_ID })

    expect(log).toEqual([['askTasksTab', { at: 5000 }]])
  })

  it.each([
    [{ id: 4, type: 'addressBook', spaceId: 2 }],
    [{ id: 5, type: 'content' }],
    [{ id: 6, type: 'content', spaceId: 99 }],
    [{ type: 'mail' }],
    [undefined],
  ])('tut in %j nichts', async (tab) => {
    const { api, log } = fakeApi()

    await runShortcut(api, tab)

    expect(log).toEqual([])
  })
})
