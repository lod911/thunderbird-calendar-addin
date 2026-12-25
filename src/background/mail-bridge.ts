// Gespräch mit dem Add-in Linus-Mail: Es fragt, Linus-Kalender antwortet. Keinem anderen Add-in
// wird geantwortet. Auf eine Frage, die diese Version nicht kennt, schweigt der Kalender;
// Linus-Mail macht dann ohne ihn weiter.
import type { FindRequest } from '../core/find-time/request'
import { LINUS_MAIL_ID } from '../platform/mail-action'

export interface MailBridgeApi {
  version(): string
  /** «Zeit finden» im Kalender-Tab öffnen */
  requestFind(wish: Omit<FindRequest, 'at'>): Promise<void>
  now(): number
}

type Request = { type?: unknown } & Record<string, unknown>

/** «Zeit finden» für die Mail, die im Linus-Editor offen ist: Die Tabelle kommt dorthin zurück */
async function findTime(api: MailBridgeApi, request: Request) {
  const { editorWindowId, subject } = request
  if (typeof editorWindowId !== 'number') return { handled: false }
  try {
    await api.requestFind({
      startMs: api.now(),
      durationMinutes: null,
      reply: null,
      editor: { windowId: editorWindowId, subject: typeof subject === 'string' ? subject : '' },
    })
    return { handled: true }
  } catch {
    return { handled: false }
  }
}

/** @returns `undefined`: keine Antwort; die Frage kam von fremder Seite oder ist unbekannt */
export function answerLinusMail(
  api: MailBridgeApi,
  message: unknown,
  senderId: string | undefined,
): Promise<unknown> | undefined {
  if (senderId !== LINUS_MAIL_ID) return undefined
  const request = (message ?? {}) as Request
  switch (request.type) {
    case 'ping':
      return Promise.resolve({ version: api.version() })
    case 'findTime':
      return findTime(api, request)
  }
  return undefined
}
