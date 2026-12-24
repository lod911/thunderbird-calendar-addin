// Der Wunsch «Aufgabe / Termin aus dieser Mail» reist als Anhang der Adresse ins Fenster.
import type { ItemRef, ItemType } from '../calendar/types'

export interface MailRequest {
  /** Thunderbirds Nummer der Mail in dieser Sitzung */
  messageId: number
  type: ItemType
}

export const mailRequestQuery = ({ messageId, type }: MailRequest): string =>
  `?mail=${messageId}&type=${type}`

/** «Im Kalender zeigen»: Der Kalender-Tab soll die Woche dieses Eintrags zeigen und ihn wählen */
export interface ShowRequest {
  ref: ItemRef
  startMs: number | null
  /** Wann verlangt; unterscheidet zwei Wünsche zum selben Eintrag */
  at: number
  /** Die Erinnerung zeigt Heutiges und Überfälliges im Bereich Heute (V139) */
  area: ShowArea
}

export type ShowArea = 'plan' | 'today'

/** So lange gilt ein Wunsch; ein älterer stammt aus einer früheren Sitzung */
const SHOW_FRESH_MS = 60_000

export function parseShowRequest(value: unknown, nowMs: number): ShowRequest | null {
  if (typeof value !== 'object' || value === null) return null
  const { ref, startMs, at, area } = value as Record<string, unknown>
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
  }
}

export function parseMailRequest(search: string): MailRequest | null {
  const query = new URLSearchParams(search)
  const messageId = Number.parseInt(query.get('mail') ?? '', 10)
  const type = query.get('type')
  if (!Number.isInteger(messageId) || (type !== 'task' && type !== 'event')) return null
  return { messageId, type }
}
