// Thunderbirds eigene Befehle an einer Mail, ausgelöst aus dem Befehlsmenü. Antworten und
// Weiterleiten gehen an Linus-Mail, wenn es installiert ist; sonst öffnet Thunderbird sein Fenster.
import type { MailAction } from '../core/commands/commands'

export const LINUS_MAIL_ID = 'mail-addin@lod911'

interface ActionApi {
  messages: { get(messageId: number): Promise<{ headerMessageId: string }> }
  compose: {
    beginReply(messageId: number, replyType: 'replyToSender' | 'replyToAll'): Promise<unknown>
    beginForward(messageId: number): Promise<unknown>
  }
  runtime: { sendMessage(extensionId: string, message: unknown): Promise<unknown> }
  mailTools: { runCommand(command: string, headerMessageId: string): Promise<boolean> }
}
const api = () => messenger as unknown as ActionApi

/**
 * Fragt das Add-in Linus-Mail. `null`: Es ist nicht installiert, abgeschaltet, oder seine Version
 * kennt die Frage nicht.
 */
export async function askLinusMail<T>(message: { type: string }): Promise<T | null> {
  try {
    return ((await api().runtime.sendMessage(LINUS_MAIL_ID, message)) as T | undefined) ?? null
  } catch {
    return null
  }
}

// Nicht `cmd_delete`: Das löscht den Ordner, wenn der Fokus im Ordnerbaum steht
const COMMANDS = { junk: 'cmd_markAsJunk', delete: 'cmd_deleteMessage' } as const

/** @returns `false`: Die Mail ist in Thunderbird nicht mehr gewählt; es ist nichts geschehen */
export async function runMailAction(messageId: number, action: MailAction): Promise<boolean> {
  const { headerMessageId } = await api().messages.get(messageId)
  if (action === 'junk' || action === 'delete') {
    return api().mailTools.runCommand(COMMANDS[action], headerMessageId)
  }
  const answer = await askLinusMail<{ handled?: boolean }>({
    type: 'respond',
    kind: action,
    messageId,
    headerMessageId,
  } as { type: string })
  if (answer?.handled) return true
  if (action === 'forward') await api().compose.beginForward(messageId)
  else
    await api().compose.beginReply(messageId, action === 'reply' ? 'replyToSender' : 'replyToAll')
  return true
}
