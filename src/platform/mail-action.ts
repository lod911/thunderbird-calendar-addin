// Thunderbirds eigene Befehle an einer Mail, ausgelöst aus dem Befehlsmenü. Antworten und
// Weiterleiten gehen an Linus-Mail, wenn es installiert ist; sonst öffnet Thunderbird sein Fenster.
import type { MarkedMails } from '../background/commands'
import type { MailAction } from '../core/commands/commands'
import { LINUS_MAIL_ID } from '../core/settings/conversation'

export { LINUS_MAIL_ID }

interface ActionApi {
  messages: { get(messageId: number): Promise<{ headerMessageId: string }> }
  compose: {
    beginReply(messageId: number, replyType: 'replyToSender' | 'replyToAll'): Promise<unknown>
    beginForward(messageId: number): Promise<unknown>
  }
  runtime: { sendMessage(extensionId: string, message: unknown): Promise<unknown> }
  mailTools: {
    runCommand(command: string, headerMessageId: string): Promise<boolean>
    markedMails(windowId: number): Promise<MarkedMails>
  }
}
const api = () => messenger as unknown as ActionApi

/**
 * Fragt ein anderes Add-in. `null`: Es ist nicht installiert, abgeschaltet, oder seine Version
 * kennt die Frage nicht.
 */
export async function askAddon<T>(addonId: string, message: { type: string }): Promise<T | null> {
  try {
    return ((await api().runtime.sendMessage(addonId, message)) as T | undefined) ?? null
  } catch {
    return null
  }
}

/** Fragt das Add-in Linus-Mail; `null` wie bei `askAddon` */
export const askLinusMail = <T>(message: { type: string }): Promise<T | null> =>
  askAddon<T>(LINUS_MAIL_ID, message)

/**
 * Was in diesem Fenster markiert ist, zugeklappte Threads ganz. Thunderbirds Schnittstelle für
 * Add-ins gäbe die Mails selbst zurück, bei sehr vielen Seite um Seite.
 */
export const markedMails = (windowId: number): Promise<MarkedMails> =>
  api().mailTools.markedMails(windowId)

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
