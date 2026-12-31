// Befehls-Gespräch, fragende Seite: die Befehle der anderen Linus-Add-ins, gelesen und ausgelöst
// über die Brücke zwischen den Add-ins. Ausgeführt werden sie dort.
import {
  type CommandsRequest,
  parseRunAnswer,
  parseSiblingCommands,
  type SiblingCommands,
} from '../core/commands/conversation'
import { isSibling, SIBLINGS } from '../core/settings/conversation'
import {
  type QuickActionCommandsAccess,
  quickActionCommandsOver,
} from '../linus-common/quick-action-commands'
import { askAddon, askLinusMail } from './mail-action'

/** Die Quick Actions gehören Linus-Mail; es sperrt und verschiebt */
export const siblingQuickActionCommands: QuickActionCommandsAccess =
  quickActionCommandsOver(askLinusMail)

/** Jedes Geschwister wird einzeln gefragt; wer nicht installiert ist oder nichts nennt, fehlt */
export async function loadSiblingCommands(): Promise<SiblingCommands[]> {
  const request: CommandsRequest = { type: 'commands' }
  const answers = await Promise.all(
    SIBLINGS.map(async ({ id }) => parseSiblingCommands(id, await askAddon(id, request))),
  )
  return answers.filter((answer) => answer !== null)
}

/** @returns `false`: Das Add-in hat den Befehl nicht ausgeführt, oder es ist nicht erreichbar */
export async function runSiblingCommand(addonId: string, id: string): Promise<boolean> {
  if (!isSibling(addonId)) return false
  const request: CommandsRequest = { type: 'runCommand', id }
  return parseRunAnswer(await askAddon(addonId, request))
}
