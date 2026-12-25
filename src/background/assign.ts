// Nach dem Absenden der Mail, die eine Aufgabe weitergibt: Erst jetzt entsteht «wartet auf …»
// (V172). Das Fenster zum Verfassen merkt sich dafür, welche Aufgabe es zuweist.
import { ASSIGN_FORMS, type AssignForm, type Waiting } from '../core/calendar/types'

/** Was zu einem Fenster zum Verfassen gemerkt ist, bis die Mail abgeschickt wird */
export interface PendingAssignment {
  calendarId: string
  id: string
  /** Die Empfänger aus dem Dialog */
  to: string[]
  form: AssignForm
}

/** Unter diesem Schlüssel liegt die Angabe, solange Thunderbird läuft (`storage.session`) */
export const pendingKey = (tabId: number): string => `assign:${tabId}`

/** Was Thunderbird nach dem Absenden meldet (`compose.onAfterSend`) */
export interface SendInfo {
  mode: string
  error?: string
  /** Die Mail, wie sie abging; ältere Thunderbird nennen sie nicht */
  details?: { to?: unknown }
}

export interface AssignApi {
  /** Was zum Fenster gemerkt ist; `undefined`: Das Fenster weist nichts zu */
  pending(tabId: number): Promise<unknown>
  forget(tabId: number): Promise<void>
  /** Schreibt den Zustand an die Aufgabe; bei einer Serie an alle Vorkommen */
  setWaiting(ref: Pick<PendingAssignment, 'calendarId' | 'id'>, waiting: Waiting): Promise<unknown>
  now(): number
}

const isText = (value: unknown): value is string => typeof value === 'string' && value !== ''
const isTextList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.length > 0 && value.every(isText)

function parsePending(value: unknown): PendingAssignment | null {
  if (typeof value !== 'object' || value === null) return null
  const { calendarId, id, to, form } = value as Record<string, unknown>
  if (!isText(calendarId) || !isText(id) || !isTextList(to)) return null
  const known = ASSIGN_FORMS.find((entry) => entry === form)
  return known ? { calendarId, id, to, form: known } : null
}

/**
 * @returns `true`: «wartet auf …» ist gesetzt. Sonst hat die Mail nichts zugewiesen, das Senden
 * ist gescheitert (ein zweiter Versuch im selben Fenster zählt), oder es gibt die Aufgabe nicht
 * mehr.
 */
export async function afterSend(api: AssignApi, tabId: number, info: SendInfo): Promise<boolean> {
  if (info.error) return false
  const stored = await api.pending(tabId)
  if (stored === undefined) return false
  await api.forget(tabId)
  const pending = parsePending(stored)
  if (!pending) return false
  // Der User kann die Empfänger im Fenster geändert haben: Die gesendete Mail geht vor
  const sent = info.details?.to
  const waiting: Waiting = {
    to: isTextList(sent) ? sent : pending.to,
    sinceMs: api.now(),
    form: pending.form,
  }
  try {
    await api.setWaiting({ calendarId: pending.calendarId, id: pending.id }, waiting)
    return true
  } catch {
    return false
  }
}
