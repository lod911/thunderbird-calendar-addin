// Wie «Mail öffnen», «Antworten» und «Weiterleiten» ausgehen und was dann dasteht (V142).
import type { Translate } from '../format/format'

export type MailActionKind = 'open' | 'reply' | 'forward'

export type MailOutcome =
  | { status: 'done' }
  /** Die Suche über alle Konten und Ordner hat nichts gefunden */
  | { status: 'gone' }
  /** Es gibt kein Mailkonto mit Absenderadresse */
  | { status: 'noSender' }
  | { status: 'failed'; reason: string }

export const MAIL_DONE: MailOutcome = { status: 'done' }
export const MAIL_GONE: MailOutcome = { status: 'gone' }
export const MAIL_NO_SENDER: MailOutcome = { status: 'noSender' }

export const failedBecause = (error: unknown): MailOutcome => ({
  status: 'failed',
  reason: error instanceof Error ? error.message : String(error),
})

const FAILED: Record<MailActionKind, string> = {
  open: 'mailOpenFailed',
  reply: 'mailReplyFailed',
  forward: 'mailForwardFailed',
}

/** Der Satz zum Ausgang; `null`, wenn alles ging */
export function mailProblem(
  kind: MailActionKind,
  outcome: MailOutcome,
  t: Translate,
): string | null {
  if (outcome.status === 'done') return null
  if (outcome.status === 'gone') return t('mailGone')
  if (outcome.status === 'noSender') {
    return t(kind === 'forward' ? 'mailNoSenderForward' : 'mailNoSenderReply')
  }
  return t(FAILED[kind], outcome.reason)
}
