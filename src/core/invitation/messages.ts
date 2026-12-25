// Was die Einladungskarte in der Mail und das Hintergrundskript einander sagen. Die Karte nennt
// nur, was der User gewählt hat; die Einladung selbst liest das Hintergrundskript aus der Mail.
import type { CardLabels, CardView } from './card'
import type { Answer } from './types'

export type CardRequest =
  /** Gibt es zur gezeigten Mail eine Karte? */
  | { type: 'card' }
  | { type: 'cardAnswer'; messageId: number; answer: Answer; calendarId: string }
  | { type: 'cardSave'; messageId: number; calendarId: string }
  | { type: 'cardApply'; messageId: number }
  | { type: 'cardFindTime'; messageId: number }

export interface Card {
  /** Thunderbirds Nummer der Mail in dieser Sitzung */
  messageId: number
  view: CardView
  labels: CardLabels
}

export interface CardReply {
  /** `null`: Zur Mail gibt es keine Karte (mehr) */
  card: Card | null
  /** Was nicht geklappt hat, als Satz für den User; sonst leer */
  problem: string
  /** Eine ruhige Zeile statt der Karte, z. B. zu einem unlesbaren `winmail.dat` (V150); sonst leer */
  notice: string
}

const ANSWERS: readonly string[] = ['accepted', 'tentative', 'declined'] satisfies Answer[]

export function parseCardRequest(value: unknown): CardRequest | null {
  if (typeof value !== 'object' || value === null) return null
  const { type, messageId, answer, calendarId } = value as Record<string, unknown>
  if (type === 'card') return { type }
  if (typeof messageId !== 'number') return null
  if (type === 'cardApply' || type === 'cardFindTime') return { type, messageId }
  if (typeof calendarId !== 'string') return null
  if (type === 'cardSave') return { type, messageId, calendarId }
  if (type === 'cardAnswer' && typeof answer === 'string' && ANSWERS.includes(answer)) {
    return { type, messageId, answer: answer as Answer, calendarId }
  }
  return null
}
