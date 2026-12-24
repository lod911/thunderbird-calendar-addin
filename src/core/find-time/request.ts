// Der Weg von der Einladung in der Mail in den Bereich «Zeit finden» (V155).

/** Die Mail, auf welche die Tabelle der Vorschläge antwortet */
export interface ReplyTarget {
  /** Die Kennung der Mail (Message-ID) */
  messageId: string
  /** Der Absender, wie er angezeigt wird */
  sender: string
  subject: string
}

/** «Andere Zeit vorschlagen»: Der Kalender-Tab soll «Zeit finden» in der Woche des Termins zeigen */
export interface FindRequest {
  startMs: number
  /** `null`: die Standard-Dauer */
  durationMinutes: number | null
  reply: ReplyTarget
  /** Wann verlangt; unterscheidet zwei Wünsche zur selben Einladung */
  at: number
}

/** So lange gilt ein Wunsch; ein älterer stammt aus einer früheren Sitzung */
const FRESH_MS = 60_000

function parseReply(value: unknown): ReplyTarget | null {
  if (typeof value !== 'object' || value === null) return null
  const { messageId, sender, subject } = value as Record<string, unknown>
  return typeof messageId === 'string' && typeof sender === 'string' && typeof subject === 'string'
    ? { messageId, sender, subject }
    : null
}

export function parseFindRequest(value: unknown, nowMs: number): FindRequest | null {
  if (typeof value !== 'object' || value === null) return null
  const { startMs, durationMinutes = null, at } = value as Record<string, unknown>
  const reply = parseReply((value as Record<string, unknown>).reply)
  if (typeof startMs !== 'number' || !reply) return null
  if (durationMinutes !== null && typeof durationMinutes !== 'number') return null
  if (typeof at !== 'number' || nowMs - at > FRESH_MS) return null
  return { startMs, durationMinutes, reply, at }
}

/** «Re: Betreff»; ein vorhandenes «Re:» oder «AW:» wird nicht verdoppelt */
export const replySubject = (subject: string): string =>
  /^(re|aw):/i.test(subject) ? subject : `Re: ${subject}`
