// Was vor dem Speichern zu fragen ist: Umfang bei Serien, Mitteilung an Eingeladene.
import type { Calendar, Item, ItemChanges, SeriesScope, WriteOptions } from '../calendar/types'

export type Operation = 'change' | 'delete' | 'create'

/**
 * `ask`: Der User wählt, ob die Eingeladenen eine Mail bekommen. `decline`: Er ist selbst
 * eingeladen und wählt, ob der Organisator eine Absage bekommt. `server`: Der Server des
 * Kalenders verschickt von sich aus; das lässt sich nicht abwählen.
 */
export type NotifyKind = 'ask' | 'decline' | 'server'

export interface Question {
  operation: Operation
  title: string
  calendarName: string
  /** Vorkommen einer Serie: nur dieses oder alle */
  askScope: boolean
  notify: NotifyKind | null
  guestCount: number
}

export interface Answer {
  scope?: SeriesScope
  notify?: boolean
}

function notifyKind(item: Item, calendar: Calendar | undefined, operation: Operation) {
  if (item.type !== 'event') return null
  const hasGuests = item.attendees.length > 0
  const asOrganizer = hasGuests && (item.isOrganizer || operation === 'create')
  const asGuest = operation === 'delete' && item.isInvitation
  if (!asOrganizer && !asGuest) return null
  if (calendar?.notifiesAttendees) return 'server'
  return asOrganizer ? 'ask' : 'decline'
}

/** `null`: Es gibt nichts zu fragen, gespeichert wird sofort. */
export function questionFor(
  item: Item,
  calendar: Calendar | undefined,
  operation: Operation,
): Question | null {
  const askScope = operation !== 'create' && item.isSeries && item.recurrenceId !== null
  const notify = notifyKind(item, calendar, operation)
  if (!askScope && !notify) return null
  return {
    operation,
    title: item.title,
    calendarName: calendar?.name ?? '',
    askScope,
    notify,
    guestCount: item.attendees.length,
  }
}

export function writeOptions(question: Question | null, answer: Answer): WriteOptions {
  const options: WriteOptions = {}
  if (question?.askScope && answer.scope) options.scope = answer.scope
  const asks = question?.notify === 'ask' || question?.notify === 'decline'
  if (asks && answer.notify !== undefined) options.notify = answer.notify
  return options
}

/** Eine Mail ist hinausgegangen: Danach gibt es kein «Rückgängig» mehr */
export const wasNotified = (question: Question | null, answer: Answer): boolean =>
  question?.notify === 'server' || (question?.notify != null && answer.notify === true)

export interface Undo {
  item: Item
  changes: ItemChanges
  options: WriteOptions
}

/**
 * Der Auftrag, der eine Änderung zurücknimmt. `saved` ist, was das Speichern geliefert hat: bei
 * «alle Vorkommen» die Serie, deren Zeiten um denselben Schritt zurückwandern.
 */
export function undoChanges(
  before: Item,
  changes: ItemChanges,
  saved: Item,
  options: WriteOptions,
): Undo {
  const wholeSeries = options.scope === 'all' && before.recurrenceId !== null
  const previous: Record<string, unknown> = {}
  for (const key of Object.keys(changes) as (keyof ItemChanges)[]) {
    const [was, now, stored] = [before[key], changes[key], saved[key]]
    const isShift =
      wholeSeries &&
      (key === 'startMs' || key === 'endMs') &&
      typeof was === 'number' &&
      typeof now === 'number' &&
      typeof stored === 'number'
    previous[key] = isShift ? stored - (now - was) : was
  }
  const scope: WriteOptions = options.scope ? { scope: options.scope } : {}
  return { item: saved, changes: previous as ItemChanges, options: scope }
}
