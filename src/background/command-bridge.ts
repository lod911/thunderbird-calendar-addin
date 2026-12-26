// Befehls-Gespräch, Seite Linus-Kalender: Die anderen Linus-Add-ins fragen nach den Befehlen und
// lassen einen ausführen. Linus-Kalender führt ihn selbst aus und holt dazu seinen Tab nach vorn.
// Keinem anderen Absender wird geantwortet.
import type { LinusTab } from '../core/commands/commands'
import { type CommandsAnswer, sharedCommands, sharedRun } from '../core/commands/conversation'
import type { TabCommand } from '../core/commands/request'
import type { Translate } from '../core/format/format'
import { isSibling } from '../core/settings/conversation'

export interface CommandBridgeApi {
  /** So heisst das Add-in in Thunderbird */
  name(): string
  t: Translate
  /** Holt den Kalender-Tab oder den Tab «Linus-Aufgaben» nach vorn */
  openTab(tab: LinusTab): Promise<void>
  /** Holt den Kalender-Tab nach vorn und lässt ihn den Befehl ausführen */
  askCalendarTab(command: TabCommand): Promise<void>
  now(): number
}

type Request = { type?: unknown } & Record<string, unknown>

async function run(api: CommandBridgeApi, id: unknown): Promise<{ ok: boolean }> {
  const found = sharedRun(id)
  if (!found) return { ok: false }
  try {
    if (found.kind === 'openTab') await api.openTab(found.tab)
    else await api.askCalendarTab({ run: found, at: api.now() })
    return { ok: true }
  } catch {
    return { ok: false }
  }
}

/** @returns `undefined`: keine Antwort; die Frage kam von fremder Seite oder gehört nicht hierher */
export function answerCommands(
  api: CommandBridgeApi,
  message: unknown,
  senderId: string | undefined,
): Promise<CommandsAnswer | { ok: boolean }> | undefined {
  if (!isSibling(senderId)) return undefined
  const request = (typeof message === 'object' && message !== null ? message : {}) as Request
  switch (request.type) {
    case 'commands':
      return Promise.resolve({ name: api.name(), commands: sharedCommands(api.t) })
    case 'runCommand':
      return run(api, request.id)
  }
  return undefined
}
