// Was im Fenster der Erinnerungen geklickt wird, führt das Hintergrundskript aus: So kann das
// Fenster sofort schliessen, und die Arbeit läuft weiter. Hier steht, was die zwei einander sagen.
import type { Item, ItemChanges, WriteOptions } from '../calendar/types'
import { itemKey } from '../view-cache/view-cache'

export interface ReminderWork {
  item: Item
  /** `null`: nur die Erinnerung verwerfen */
  changes: ItemChanges | null
  options: WriteOptions
}

/**
 * `saved`: der Eintrag, wie er nach der Änderung im Kalender steht; ohne Änderung `null`.
 * `isUnsent`: Die Arbeit hat das Hintergrundskript gar nicht erreicht; es merkt dann auch keinen
 * Fehler.
 */
export type WorkOutcome =
  { ok: true; saved: Item | null } | { ok: false; error: string; isUnsent?: true }

/** Eine Arbeit, die im Hintergrund gescheitert ist; das Fenster meldet sie */
export interface ReminderFailure {
  /** `itemKey` des Eintrags: Seine Karte steht wieder im Fenster */
  key: string
  title: string
  error: string
}

export const WORK_MESSAGE = 'reminderWork'
/** Fragt, ob alles Übergebene angekommen ist: Erst danach schliesst das Fenster */
export const SENT_MESSAGE = 'reminderWorkSent'
/** Holt die gemerkten Fehler ab; das Hintergrundskript vergisst sie damit */
export const TAKE_MESSAGE = 'reminderFailuresTaken'
/** Unter diesem Schlüssel stehen die Fehler, bis ein Fenster sie abholt */
export const FAILURES_KEY = 'reminderFailures'

export type WindowMessage =
  { type: 'work'; work: ReminderWork } | { type: 'sent' } | { type: 'take' }

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function parseWork(value: unknown): ReminderWork | null {
  if (!isRecord(value)) return null
  const { item, changes, options } = value
  if (!isRecord(item) || !isRecord(options)) return null
  if (typeof item.id !== 'string' || typeof item.calendarId !== 'string') return null
  if (changes !== null && !isRecord(changes)) return null
  return {
    item: item as unknown as Item,
    changes: changes as ItemChanges | null,
    options: options as WriteOptions,
  }
}

/** `null`: Die Nachricht kommt nicht vom Fenster der Erinnerungen */
export function parseWindowMessage(message: unknown): WindowMessage | null {
  if (!isRecord(message)) return null
  if (message.type === SENT_MESSAGE) return { type: 'sent' }
  if (message.type === TAKE_MESSAGE) return { type: 'take' }
  if (message.type !== WORK_MESSAGE) return null
  const work = parseWork(message.work)
  return work ? { type: 'work', work } : null
}

const isFailure = (value: unknown): value is ReminderFailure =>
  isRecord(value) &&
  typeof value.key === 'string' &&
  typeof value.title === 'string' &&
  typeof value.error === 'string'

export const parseFailures = (stored: unknown): ReminderFailure[] =>
  Array.isArray(stored) ? stored.filter(isFailure) : []

/**
 * Woran das Fenster eine weggenommene Karte erkennt: der Eintrag in genau diesem Stand. Wird er
 * nach einer Änderung erneut fällig, ist es eine neue Erinnerung, und ihre Karte steht wieder da.
 */
export const reminderMark = (item: Item): string =>
  `${itemKey(item)}\n${item.lastModifiedMs ?? ''}\n${item.startMs ?? ''}`

/** Die Karten des Fensters: was fällig ist, ohne was schon erledigt, verlegt oder verworfen wurde */
export const shownReminders = (list: Item[], hidden: readonly string[]): Item[] =>
  hidden.length === 0 ? list : list.filter((item) => !hidden.includes(reminderMark(item)))

/** Die Arbeit ist gescheitert: Die Erinnerung ist noch da, und ihre Karte steht wieder im Fenster */
export function withoutFailed(hidden: string[], failures: readonly ReminderFailure[]): string[] {
  const isFailed = (mark: string) => failures.some(({ key }) => mark.startsWith(`${key}\n`))
  return hidden.some(isFailed) ? hidden.filter((mark) => !isFailed(mark)) : hidden
}

/** So lange gilt eine plötzlich leere Liste noch nicht */
export const EMPTY_CONFIRM_MS = 400

/**
 * Liest die fälligen Erinnerungen. Thunderbird leert die Liste für einen Augenblick, wenn es die
 * Alarme eines Kalenders neu lädt, etwa nach einer Änderung darin. Eine Liste, die eben noch
 * etwas enthielt und nun leer ist, gilt darum erst, wenn sie nach einem Moment noch leer ist:
 * Sonst schlösse das Fenster und ginge gleich wieder auf.
 */
export async function readSettled(
  read: () => Promise<Item[]>,
  wait: (ms: number) => Promise<void>,
  wasEmpty: boolean,
): Promise<Item[]> {
  const list = await read()
  if (list.length > 0 || wasEmpty) return list
  await wait(EMPTY_CONFIRM_MS)
  return read()
}
