// Wie «Mail öffnen», «Mail im Ordner anzeigen», «Antworten» und «Weiterleiten» ausgehen und was dann dasteht (V142).
import type { Translate } from '../format/format'

/** `compose`: die neue Mail aus «Zeit finden»; `assign`: die Mail, die eine Aufgabe weitergibt */
export type MailActionKind = 'open' | 'show' | 'reply' | 'forward' | 'compose' | 'assign'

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
  show: 'mailShowFailed',
  reply: 'mailReplyFailed',
  forward: 'mailForwardFailed',
  compose: 'mailComposeFailed',
  assign: 'mailAssignFailed',
}
const NO_SENDER: Record<MailActionKind, string> = {
  open: 'mailNoSenderReply',
  show: 'mailNoSenderReply',
  reply: 'mailNoSenderReply',
  forward: 'mailNoSenderForward',
  compose: 'mailNoSenderCompose',
  assign: 'mailNoSenderAssign',
}

/** Der Satz zum Ausgang; `null`, wenn alles ging */
export function mailProblem(
  kind: MailActionKind,
  outcome: MailOutcome,
  t: Translate,
): string | null {
  if (outcome.status === 'done') return null
  if (outcome.status === 'gone') return t('mailGone')
  if (outcome.status === 'noSender') return t(NO_SENDER[kind])
  return t(FAILED[kind], outcome.reason)
}
