// K12.14: Befehls-Gespräch, Seite Linus-Kalender: Die anderen Linus-Add-ins fragen nach den
// Befehlen und lassen einen ausführen.
import { describe, expect, it } from 'vitest'
import { t } from '../../tests/support/texts'
import { answerCommands, type CommandBridgeApi } from './command-bridge'

const SEARCH = 'search-addin@lod911'

function fakeApi({ error = null as string | null } = {}) {
  const log: unknown[][] = []
  const api: CommandBridgeApi = {
    name: () => 'Linus-Kalender',
    t,
    openTab: async (tab) => {
      log.push(['openTab', tab])
      if (error) throw new Error(error)
    },
    askCalendarTab: async (command) => {
      log.push(['askCalendarTab', command])
      if (error) throw new Error(error)
    },
    now: () => 1234,
  }
  return { api, log }
}

describe('Befehls-Gespräch: Linus-Kalender antwortet (K12.14)', () => {
  it('nennt seinen Namen und seine Befehle', async () => {
    const { api, log } = fakeApi()

    const answer = await answerCommands(api, { type: 'commands' }, SEARCH)

    expect(answer).toMatchObject({ name: 'Linus-Kalender' })
    expect((answer as { commands: { id: string }[] }).commands.map(({ id }) => id)).toEqual([
      'open-calendar',
      'open-tasks',
      'new-event',
      'new-task',
      'goto-plan',
      'goto-find',
      'goto-today',
      'sync',
      'settings',
    ])
    expect(log).toEqual([])
  })

  it('holt für «Linus-Aufgaben öffnen» den Tab der Aufgaben nach vorn', async () => {
    const { api, log } = fakeApi()

    expect(await answerCommands(api, { type: 'runCommand', id: 'open-tasks' }, SEARCH)).toEqual({
      ok: true,
    })
    expect(log).toEqual([['openTab', 'tasks']])
  })

  it('lässt «Neue Aufgabe» den Kalender-Tab ausführen; der kommt dabei nach vorn', async () => {
    const { api, log } = fakeApi()

    expect(await answerCommands(api, { type: 'runCommand', id: 'new-task' }, SEARCH)).toEqual({
      ok: true,
    })
    expect(log).toEqual([['askCalendarTab', { run: { kind: 'new', type: 'task' }, at: 1234 }]])
  })

  it('öffnet für «Einstellungen von Linus-Kalender» den Dialog im Kalender-Tab', async () => {
    const { api, log } = fakeApi()

    await answerCommands(api, { type: 'runCommand', id: 'settings' }, SEARCH)

    expect(log).toEqual([['askCalendarTab', { run: { kind: 'settings' }, at: 1234 }]])
  })

  it('sagt «nicht ausgeführt» bei einer Kennung, die es nicht gibt, und tut nichts', async () => {
    const { api, log } = fakeApi()

    expect(await answerCommands(api, { type: 'runCommand', id: 'item-delete' }, SEARCH)).toEqual({
      ok: false,
    })
    expect(await answerCommands(api, { type: 'runCommand' }, SEARCH)).toEqual({ ok: false })
    expect(log).toEqual([])
  })

  it('sagt «nicht ausgeführt», wenn Thunderbird den Tab nicht öffnet', async () => {
    const { api } = fakeApi({ error: 'Kein Hauptfenster' })

    expect(await answerCommands(api, { type: 'runCommand', id: 'open-calendar' }, SEARCH)).toEqual({
      ok: false,
    })
    expect(await answerCommands(api, { type: 'runCommand', id: 'sync' }, SEARCH)).toEqual({
      ok: false,
    })
  })

  it('antwortet nur den Linus-Add-ins', () => {
    const { api, log } = fakeApi()

    expect(answerCommands(api, { type: 'commands' }, 'fremd@example.com')).toBeUndefined()
    expect(answerCommands(api, { type: 'runCommand', id: 'sync' }, undefined)).toBeUndefined()
    expect(answerCommands(api, { type: 'runCommand', id: 'sync' }, 'calendar-addin@lod911')).toBe(
      undefined,
    )
    expect(log).toEqual([])
  })

  it('überhört andere Fragen', () => {
    const { api } = fakeApi()

    expect(answerCommands(api, { type: 'settings' }, SEARCH)).toBeUndefined()
    expect(answerCommands(api, null, SEARCH)).toBeUndefined()
  })
})
