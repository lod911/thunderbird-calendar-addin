// Ein Befehl, der einem anderen Linus-Add-in gehört (K12.14): Es führt ihn selbst aus und holt
// sein Fenster nach vorn. Führt es ihn nicht aus, steht das in einer Meldung.
import type { CommandRun } from '../../core/commands/commands'
import { useActions } from '../actions'
import { type SiblingServices, t, useApp } from '../app-context'

export type SiblingRun = Extract<CommandRun, { kind: 'sibling' | 'quickAction' }>

/** Lässt ihn ausführen. Ergibt den Grund, wenn es nicht ging, sonst `null` */
export async function runSibling(
  siblings: SiblingServices,
  command: SiblingRun,
): Promise<string | null> {
  if (command.kind === 'quickAction') {
    const answer = await siblings.runQuickAction(command.run)
    return answer.ok ? null : answer.message
  }
  const isDone = await siblings.runCommand(command.addonId, command.id).catch(() => false)
  return isDone ? null : t('commandSiblingFailed')
}

export function useSiblingCommand(): (command: SiblingRun) => void {
  const { siblings } = useApp()
  const { toast } = useActions()
  return (command) =>
    void runSibling(siblings, command).then((failure) => {
      if (failure) toast(failure, { isError: true })
    })
}
