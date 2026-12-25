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

/** Nur was sich hier ändert, geht die Eingeladenen etwas an; eine Erinnerung etwa nicht */
const CONCERNS_GUESTS: ReadonlySet<string> = new Set<keyof ItemChanges>([
  'title',
  'startMs',
  'endMs',
  'isAllDay',
  'location',
  'descriptionText',
  'descriptionHtml',
  'attendees',
])
const REPEAT: ReadonlySet<string> = new Set<keyof ItemChanges>([
  'repeat',
  'repeatUntilMs',
  'repeatRule',
])
const COMPLETION: ReadonlySet<string> = new Set<keyof ItemChanges>([
  'isCompleted',
  'percentComplete',
])

/** Die Eingeladenen ohne den User selbst, der als Organisator oft mit auf der Liste steht */
const guestsOf = ({ attendees }: Pick<Item, 'attendees'>) =>
  attendees.filter((attendee) => !attendee.isOrganizer)

/** Die Eingeladenen nach der Änderung; fällt der Letzte weg, die bisherigen: Sie bekommen die Absage */
function concernedGuests(item: Item, changes: ItemChanges | undefined) {
  const after = changes?.attendees ? guestsOf({ attendees: changes.attendees }) : []
  return after.length > 0 ? after : guestsOf(item)
}

/**
 * Der Umfang, der sich bei einem Vorkommen einer Serie ohne Frage ergibt. Abhaken gilt immer nur
 * für dieses: Alle Vorkommen auf einmal zu erledigen will niemand. Die Wiederholung gehört der
 * ganzen Serie.
 */
export function impliedScope(item: Item, changes: ItemChanges | undefined): SeriesScope | null {
  const keys = Object.keys(changes ?? {})
  if (!item.isSeries || item.recurrenceId === null || keys.length === 0) return null
  if (keys.some((key) => REPEAT.has(key))) return 'all'
  // «wartet auf …» gehört der ganzen Serie: Zugewiesen ist die Aufgabe, nicht ein Vorkommen (V172)
  if (keys.every((key) => key === 'waiting')) return 'all'
  return keys.every((key) => COMPLETION.has(key)) ? 'this' : null
}

function notifyKind(
  item: Item,
  calendar: Calendar | undefined,
  operation: Operation,
  changes: ItemChanges | undefined,
) {
  if (item.type !== 'event') return null
  if (changes && !Object.keys(changes).some((key) => CONCERNS_GUESTS.has(key))) return null
  const hasGuests = concernedGuests(item, changes).length > 0
  // Wer als Erster jemanden einlädt, wird damit zum Organisator
  const isFirstInvite = guestsOf(item).length === 0 && !item.isInvitation
  const asOrganizer = hasGuests && (item.isOrganizer || operation === 'create' || isFirstInvite)
  const asGuest = operation === 'delete' && item.isInvitation
  if (!asOrganizer && !asGuest) return null
  if (calendar?.notifiesAttendees) return 'server'
  // Ohne Absenderadresse ginge nichts hinaus: Das seitliche Feld sagt es, gefragt wird nicht
  if (calendar && !calendar.hasSender) return null
  return asOrganizer ? 'ask' : 'decline'
}

/**
 * @param changes Beim Ändern: was sich ändert. Ohne Angabe gilt, dass es die Eingeladenen betrifft.
 * @returns `null`: Es gibt nichts zu fragen, gespeichert wird sofort.
 */
export function questionFor(
  item: Item,
  calendar: Calendar | undefined,
  operation: Operation,
  changes?: ItemChanges,
): Question | null {
  const askScope =
    operation !== 'create' &&
    item.isSeries &&
    item.recurrenceId !== null &&
    !impliedScope(item, changes)
  const notify = notifyKind(item, calendar, operation, changes)
  if (!askScope && !notify) return null
  return {
    operation,
    title: item.title,
    calendarName: calendar?.name ?? '',
    askScope,
    notify,
    guestCount: concernedGuests(item, changes).length,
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
