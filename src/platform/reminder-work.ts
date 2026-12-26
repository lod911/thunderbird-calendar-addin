// Der Weg zwischen dem Fenster der Erinnerungen und dem Hintergrundskript: Das Fenster übergibt,
// was geklickt wurde, und schliesst; das Hintergrundskript führt es aus und merkt, was scheitert.
import {
  FAILURES_KEY,
  parseFailures,
  type ReminderFailure,
  type ReminderWork,
  SENT_MESSAGE,
  TAKE_MESSAGE,
  WORK_MESSAGE,
  type WorkOutcome,
} from '../core/reminder/work'

interface WorkApi {
  runtime: { sendMessage(message: unknown): Promise<unknown> }
  storage: {
    session: {
      get(key: string): Promise<Record<string, unknown>>
      set(values: Record<string, unknown>): Promise<void>
    }
  }
}
const api = () => messenger as unknown as WorkApi

const isOutcome = (value: unknown): value is WorkOutcome =>
  typeof value === 'object' && value !== null && typeof (value as WorkOutcome).ok === 'boolean'

/** Im Fenster: übergibt die Arbeit. Der Ausgang kommt nur an, solange das Fenster noch offen ist. */
export async function sendReminderWork(work: ReminderWork): Promise<WorkOutcome> {
  try {
    const answer = await api().runtime.sendMessage({ type: WORK_MESSAGE, work })
    if (isOutcome(answer)) return answer
    return { ok: false, error: 'Keine Antwort des Hintergrundskripts', isUnsent: true }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
      isUnsent: true,
    }
  }
}

/**
 * Im Fenster, vor dem Schliessen: Nachrichten kommen in ihrer Reihenfolge an. Ist diese
 * beantwortet, hat das Hintergrundskript auch alle Arbeit davor.
 */
export async function reminderWorkSent(): Promise<void> {
  if ((await api().runtime.sendMessage({ type: SENT_MESSAGE })) !== true) {
    throw new Error('Das Hintergrundskript hat die Arbeit nicht bestätigt')
  }
}

/** Im Fenster: holt ab, was im Hintergrund gescheitert ist; jeder Fehler kommt genau einmal */
export const takeReminderFailures = async (): Promise<ReminderFailure[]> =>
  parseFailures(await api().runtime.sendMessage({ type: TAKE_MESSAGE }))

/** Im Fenster: meldet, sobald ein neuer Fehler gemerkt ist. Liefert die Funktion zum Abmelden. */
export function onReminderFailures(listener: () => void): () => void {
  const onChanged = (changes: Record<string, { newValue?: unknown }>, area: string) => {
    if (area !== 'session' || !changes[FAILURES_KEY]) return
    if (parseFailures(changes[FAILURES_KEY].newValue).length > 0) listener()
  }
  messenger.storage.onChanged.addListener(onChanged)
  return () => messenger.storage.onChanged.removeListener(onChanged)
}

/** Im Hintergrund: die Fehler, die noch kein Fenster abgeholt hat */
export const storedReminderFailures = async (): Promise<ReminderFailure[]> =>
  parseFailures((await api().storage.session.get(FAILURES_KEY))[FAILURES_KEY])

export const storeReminderFailures = (list: ReminderFailure[]): Promise<void> =>
  api().storage.session.set({ [FAILURES_KEY]: list })
