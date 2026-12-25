// Der Wunsch «Aufgabe / Termin aus dieser Mail» reist als Anhang der Adresse ins Fenster.
import type { ItemRef, ItemType } from '../calendar/types'
import { QUICK_RULES, type QuickAction, type QuickRule } from '../quick/quick'

export interface MailRequest {
  /** Thunderbirds Nummer der Mail in dieser Sitzung */
  messageId: number
  type: ItemType
  /** Eine Schnellaktion: Der Eintrag entsteht sofort, ohne Feld (V162) */
  quick?: QuickAction
}

const ALL_DAY = 'allDay'
const DAY_MINUTES = 24 * 60

export function mailRequestQuery({ messageId, type, quick }: MailRequest): string {
  const base = `?mail=${messageId}&type=${type}`
  if (!quick) return base
  const calendar =
    quick.calendarId === null ? '' : `&calendar=${encodeURIComponent(quick.calendarId)}`
  return `${base}&quick=${quick.rule}.${quick.minute ?? ALL_DAY}${calendar}`
}

/** Was der Hintergrund im niedrigen Fenster melden kann, ohne dass eine Seite offen ist (V173) */
export const NOTICE_KINDS = ['assignNotSaved'] as const
export type NoticeKind = (typeof NOTICE_KINDS)[number]

export interface NoticeRequest {
  kind: NoticeKind
  /** Der Grund in Worten; leer: nicht bekannt */
  reason: string
}

export const noticeQuery = ({ kind, reason }: NoticeRequest): string =>
  `?notice=${kind}&reason=${encodeURIComponent(reason)}`

export function parseNoticeRequest(search: string): NoticeRequest | null {
  const query = new URLSearchParams(search)
  const kind = NOTICE_KINDS.find((entry) => entry === query.get('notice'))
  return kind ? { kind, reason: query.get('reason') ?? '' } : null
}

/** «Im Kalender zeigen»: Der Kalender-Tab soll die Woche dieses Eintrags zeigen und ihn wählen */
export interface ShowRequest {
  ref: ItemRef
  startMs: number | null
  /** Wann verlangt; unterscheidet zwei Wünsche zum selben Eintrag */
  at: number
  /** Die Erinnerung zeigt Heutiges und Überfälliges im Bereich Heute (V139) */
  area: ShowArea
  /** Das Feld des Eintrags geht gleich auf: statt Thunderbirds eigenem Fenster (V180) */
  isOpen?: true
}

export type ShowArea = 'plan' | 'today'

/** So lange gilt ein Wunsch; ein älterer stammt aus einer früheren Sitzung */
const SHOW_FRESH_MS = 60_000

export function parseShowRequest(value: unknown, nowMs: number): ShowRequest | null {
  if (typeof value !== 'object' || value === null) return null
  const { ref, startMs, at, area, isOpen } = value as Record<string, unknown>
  if (typeof ref !== 'object' || ref === null) return null
  const { calendarId, id, recurrenceId = null } = ref as Record<string, unknown>
  if (typeof calendarId !== 'string' || typeof id !== 'string') return null
  if (recurrenceId !== null && typeof recurrenceId !== 'string') return null
  if (startMs !== null && typeof startMs !== 'number') return null
  if (typeof at !== 'number' || nowMs - at > SHOW_FRESH_MS) return null
  return {
    ref: { calendarId, id, recurrenceId },
    startMs,
    at,
    area: area === 'today' ? 'today' : 'plan',
    ...(isOpen === true && { isOpen }),
  }
}

export function parseMailRequest(search: string): MailRequest | null {
  const query = new URLSearchParams(search)
  const messageId = Number.parseInt(query.get('mail') ?? '', 10)
  const type = query.get('type')
  if (!Number.isInteger(messageId) || (type !== 'task' && type !== 'event')) return null
  const wish = query.get('quick')
  if (wish === null) return { messageId, type }
  const [rule, time, ...rest] = wish.split('.')
  if (!QUICK_RULES.includes(rule as QuickRule) || time === undefined || rest.length > 0) return null
  const minute = time === ALL_DAY ? null : /^\d+$/.test(time) ? Number(time) : Number.NaN
  if (minute !== null && !(minute < DAY_MINUTES)) return null
  return {
    messageId,
    type,
    quick: { type, rule: rule as QuickRule, minute, calendarId: query.get('calendar') },
  }
}
