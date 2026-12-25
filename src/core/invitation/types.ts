// Eine Einladung aus einer Mail, wie das Experiment sie mit Thunderbirds eigener Mechanik liest
// (V146). Der Zustand kommt aus dem Kalender, nicht aus einem eigenen Speicher (V147).
import type { AttendeeStatus, Item } from '../calendar/types'

/**
 * `request`: Einladung; `cancel`: Absage des Organisators; `reply`: Antwort eines Eingeladenen;
 * `publish`: ein Termin zum Eintragen, ohne dass jemand eine Antwort erwartet
 */
export type InvitationMethod = 'request' | 'cancel' | 'reply' | 'publish' | 'other'

export type InvitationState =
  /** Einladung: steht in keinem Kalender */
  | 'new'
  /** Einladung: steht im Kalender, noch unbeantwortet (z. B. vom Server eingetragen) */
  | 'open'
  /** Einladung: Im Kalender steht eine ältere Fassung */
  | 'update'
  /** Einladung: beantwortet, im Kalender steht dieselbe Fassung */
  | 'answered'
  /** Einladung: Im Kalender steht eine neuere Fassung */
  | 'outdated'
  /** Absage oder Antwort: lässt sich im Kalender nachtragen */
  | 'pending'
  /** Absage oder Antwort: Der Kalender ist schon auf dem Stand */
  | 'done'
  /** Antwort: Der Termin dazu steht in keinem Kalender */
  | 'missing'
  /** Kein beschreibbarer Kalender nimmt Einladungen an */
  | 'noCalendar'
  | 'unsupported'

export type Answer = Exclude<AttendeeStatus, 'pending'>

export interface Person {
  name: string
  email: string
}

export interface Invitation {
  method: InvitationMethod
  state: InvitationState
  /** Der Termin laut Einladung; `calendarId` ist leer */
  item: Item
  organizer: Person | null
  /** Steht der User unter den Eingeladenen? Sonst geht keine Antwort hinaus. */
  isInvited: boolean
  /** Bei einer Antwort: wer geantwortet hat und wie */
  replier: (Person & { status: AttendeeStatus }) | null
  /** Der Termin, wie er schon im Kalender steht */
  existing: { calendarId: string; ownStatus: AttendeeStatus | null } | null
  /** Kalender, deren Server die Antwort selbst verschickt (V147) */
  selfNotifying: string[]
}

export interface AnswerResult {
  isSent: boolean
  /** Warum sich die Antwort nicht senden liess */
  reason?: string
}
