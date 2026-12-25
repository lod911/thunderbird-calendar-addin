// Der Weg in den Bereich «Zeit finden»: von der Einladung in der Mail (V155) und aus einer Mail,
// die im Linus-Editor offen ist (K8.9).

/** Die Mail, auf welche die Tabelle der Vorschläge antwortet */
export interface ReplyTarget {
  /** Die Kennung der Mail (Message-ID) */
  messageId: string
  /** Der Absender, wie er angezeigt wird */
  sender: string
  subject: string
}

/** Die Mail, die im Linus-Editor offen ist: Die Tabelle kommt dort an die Schreibmarke */
export interface EditorTarget {
  /** Das Fenster des Editors, wie Thunderbird es nummeriert */
  windowId: number
  subject: string
}

/**
 * «Andere Zeit vorschlagen» oder «Zeit finden» aus dem Editor: Der Kalender-Tab soll «Zeit
 * finden» zeigen. Genau ein Ziel ist gesetzt: die Antwort oder die offene Mail.
 */
export interface FindRequest {
  startMs: number
  /** `null`: die Standard-Dauer */
  durationMinutes: number | null
  reply: ReplyTarget | null
  editor?: EditorTarget
  /** Wann verlangt; unterscheidet zwei Wünsche zum selben Ziel */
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

function parseEditor(value: unknown): EditorTarget | null {
  if (typeof value !== 'object' || value === null) return null
  const { windowId, subject } = value as Record<string, unknown>
  return typeof windowId === 'number' && typeof subject === 'string' ? { windowId, subject } : null
}

export function parseFindRequest(value: unknown, nowMs: number): FindRequest | null {
  if (typeof value !== 'object' || value === null) return null
  const { startMs, durationMinutes = null, at } = value as Record<string, unknown>
  const reply = parseReply((value as Record<string, unknown>).reply)
  const editor = parseEditor((value as Record<string, unknown>).editor)
  if (typeof startMs !== 'number' || (!reply && !editor)) return null
  if (durationMinutes !== null && typeof durationMinutes !== 'number') return null
  if (typeof at !== 'number' || nowMs - at > FRESH_MS) return null
  return { startMs, durationMinutes, reply, ...(editor && { editor }), at }
}

/** «Re: Betreff»; ein vorhandenes «Re:» oder «AW:» wird nicht verdoppelt */
export const replySubject = (subject: string): string =>
  /^(re|aw):/i.test(subject) ? subject : `Re: ${subject}`
