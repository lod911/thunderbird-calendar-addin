// Die Arbeit aus dem Fenster der Erinnerungen: ändern, dann die Erinnerung verwerfen. Sie läuft
// hier im Hintergrundskript, damit das Fenster nicht auf sie warten muss. Scheitert sie, bleibt
// die Erinnerung bei Thunderbird stehen, und das Fenster erscheint wieder und meldet den Fehler.
import type { Item, ItemChanges, WriteOptions } from '../core/calendar/types'
import {
  parseWindowMessage,
  type ReminderFailure,
  type ReminderWork,
  type WorkOutcome,
} from '../core/reminder/work'
import { itemKey } from '../core/view-cache/view-cache'

/** Der Teil von Thunderbird, den die Arbeit braucht */
export interface ReminderWorkApi {
  modify(item: Item, changes: ItemChanges, options: WriteOptions): Promise<Item>
  dismiss(item: Item): Promise<void>
  /** Die Fehler, die noch kein Fenster gemeldet hat */
  failures(): Promise<ReminderFailure[]>
  saveFailures(list: ReminderFailure[]): Promise<void>
  /** Zeigt das Fenster der Erinnerungen; es holt die Fehler ab und meldet sie */
  showWindow(): Promise<void>
}

const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

let storing: Promise<unknown> = Promise.resolve()

/** Lesen und Schreiben der Fehler der Reihe nach: Keiner überschreibt den anderen */
function inTurn<T>(run: () => Promise<T>): Promise<T> {
  const next = storing.catch(() => {}).then(run)
  storing = next
  return next
}

async function fail(
  api: ReminderWorkApi,
  work: ReminderWork,
  error: unknown,
): Promise<WorkOutcome> {
  const text = errorText(error)
  const failure = { key: itemKey(work.item), title: work.item.title, error: text }
  try {
    await inTurn(async () => api.saveFailures([...(await api.failures()), failure]))
    await api.showWindow()
  } catch (problem) {
    console.error('[Linus-Kalender] Fehler der Erinnerung nicht gemeldet', problem)
  }
  return { ok: false, error: text }
}

/**
 * Ändert den Eintrag, wenn etwas zu ändern ist, und verwirft dann seine Erinnerung. Nach einer
 * gescheiterten Änderung bleibt die Erinnerung stehen.
 */
export async function settleReminder(
  api: ReminderWorkApi,
  work: ReminderWork,
): Promise<WorkOutcome> {
  let saved: Item | null = null
  if (work.changes) {
    try {
      saved = await api.modify(work.item, work.changes, work.options)
    } catch (error) {
      return fail(api, work, error)
    }
  }
  try {
    await api.dismiss(work.item)
  } catch (error) {
    // Nach einer Änderung nimmt Thunderbird die Erinnerung selbst weg; das Verwerfen ist dann nur
    // zur Sicherheit
    if (!work.changes) return fail(api, work, error)
  }
  return { ok: true, saved }
}

/** Gibt die gemerkten Fehler heraus und vergisst sie */
const takeFailures = (api: ReminderWorkApi): Promise<ReminderFailure[]> =>
  inTurn(async () => {
    const list = await api.failures()
    if (list.length > 0) await api.saveFailures([])
    return list
  })

/** Antwortet dem Fenster der Erinnerungen; `undefined`: Die Nachricht ist nicht von ihm */
export function answerReminderWindow(
  api: ReminderWorkApi,
  message: unknown,
): Promise<WorkOutcome | ReminderFailure[] | true> | undefined {
  const request = parseWindowMessage(message)
  if (!request) return undefined
  if (request.type === 'work') return settleReminder(api, request.work)
  if (request.type === 'take') return takeFailures(api)
  return Promise.resolve(true)
}

/** Ein Fenster ist zugegangen: Was es nicht mehr melden konnte, zeigt ein neues */
export async function afterWindowClosed(api: ReminderWorkApi): Promise<void> {
  if ((await inTurn(() => api.failures())).length > 0) await api.showWindow()
}
