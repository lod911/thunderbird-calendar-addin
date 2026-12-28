// Dünne Hülle um das Experiment calendarData (src/experiment/calendar-data.js).
import type {
  Calendar,
  CalendarChange,
  CalendarItems,
  Change,
  Item,
  ItemChanges,
  ItemDraft,
  ItemRef,
  MoveTarget,
  NotifyOption,
  SeriesScope,
  TaskFilter,
  WriteOptions,
} from '../core/calendar/types'
import type { Translate } from '../core/format/format'
import type { Answer, AnswerResult, Invitation } from '../core/invitation/types'
import {
  changesToStored,
  itemFromStored,
  type StoredChanges,
  type StoredItem,
} from '../core/mail/excerpt'
import { getMessage } from './i18n'

interface ApiEvent<T> {
  addListener(listener: (value: T) => void): void
  removeListener(listener: (value: T) => void): void
}

/** Jenseits der Grenze liegen Mailverweis und Auszug als zwei Texte am Eintrag */
interface StoredItems extends Omit<CalendarItems, 'items'> {
  items: StoredItem[]
}
type StoredDraft = StoredChanges & Pick<ItemDraft, 'calendarId' | 'type' | 'title'>
type StoredInvitation = Omit<Invitation, 'item'> & { item: StoredItem }

interface CalendarDataApi {
  listCalendars(): Promise<Calendar[]>
  getItems(startMs: number, endMs: number, calendarIds?: string[]): Promise<StoredItems[]>
  getTasks(filter: TaskFilter): Promise<StoredItems[]>
  getDoneTasks(sinceMs: number): Promise<StoredItems[]>
  getTaskRows(): Promise<StoredItems[]>
  getLinked(linkId: string): Promise<StoredItems[]>
  addItem(draft: StoredDraft, notify: boolean): Promise<StoredItem>
  addItems(drafts: StoredDraft[], notify: boolean): Promise<StoredItem[]>
  modifyItem(
    ref: ItemRef,
    changes: StoredChanges,
    scope: SeriesScope,
    notify: boolean,
  ): Promise<StoredItem>
  deleteItem(ref: ItemRef, scope: SeriesScope, notify: boolean): Promise<void>
  moveItem(
    ref: ItemRef,
    target: MoveTarget,
    changes: StoredChanges,
    notify: boolean,
  ): Promise<StoredItem>
  restoreItem(ref: ItemRef, replacement: ItemRef | null): Promise<StoredItem>
  getReminders(): Promise<StoredItem[]>
  lookUpItem(ref: ItemRef): Promise<StoredItem | null>
  dismissReminder(ref: ItemRef): Promise<void>
  readInvitation(messageId: number, ics: string): Promise<StoredInvitation>
  answerInvitation(
    messageId: number,
    ics: string,
    answer: Answer,
    calendarId: string,
  ): Promise<AnswerResult>
  applyInvitation(messageId: number, ics: string): Promise<void>
  saveInvitation(messageId: number, ics: string, calendarId: string): Promise<void>
  onChange: ApiEvent<{ what: Change['what']; item: StoredItem }>
  onCalendarChange: ApiEvent<CalendarChange>
  onReminder: ApiEvent<void>
}

const api = () => (messenger as unknown as { calendarData: CalendarDataApi }).calendarData

const t: Translate = (key, ...values) => getMessage(key, values.map(String))
const toItem = (stored: StoredItem): Item => itemFromStored(stored, t)
const toItems = (perCalendar: StoredItems[]): CalendarItems[] =>
  perCalendar.map((read) => ({ ...read, items: read.items.map(toItem) }))
const toStored = (changes: ItemChanges): StoredChanges => changesToStored(changes, t)

/** Meldet den Zuhörer an und liefert die Funktion, die ihn wieder abmeldet */
function listen<T>(event: ApiEvent<T>, listener: (value: T) => void): () => void {
  event.addListener(listener)
  return () => event.removeListener(listener)
}

export const listCalendars = (): Promise<Calendar[]> => api().listCalendars()

/**
 * Termine und Aufgaben mit Datum im Zeitraum, je Kalender; Serien als einzelne Vorkommen.
 * Ohne `calendarIds` aus allen eingeschalteten Kalendern.
 */
export const getItems = (
  startMs: number,
  endMs: number,
  calendarIds?: string[],
): Promise<CalendarItems[]> =>
  (calendarIds ? api().getItems(startMs, endMs, calendarIds) : api().getItems(startMs, endMs)).then(
    toItems,
  )

/** Aufgaben ohne Rücksicht auf ihr Datum, auch die ungeplanten */
export const getTasks = (filter: TaskFilter): Promise<CalendarItems[]> =>
  api().getTasks(filter).then(toItems)

/** Seit `sinceMs` abgehakte Aufgaben, gleich wann sie fällig waren (Bereich Heute) */
export const getDoneTasks = (sinceMs: number): Promise<CalendarItems[]> =>
  api().getDoneTasks(sinceMs).then(toItems)

/**
 * Alle Aufgaben, offene und erledigte, für den Tab «Linus-Aufgaben»; eine Serie als eine Zeile
 * mit ihrem nächsten offenen Vorkommen
 */
export const getTaskRows = (): Promise<CalendarItems[]> => api().getTaskRows().then(toItems)

/** Die verknüpften Termine mit dieser Kennung aus allen Kalendern, gleich wann sie sind */
export const getLinked = (linkId: string): Promise<CalendarItems[]> =>
  api().getLinked(linkId).then(toItems)

/** Die Kennwörter, mit denen das Experiment einen Fehler beim Schreiben meldet */
const ERROR_MESSAGES = {
  'calendar-read-only': 'errorCalendarReadOnly',
  'item-read-only': 'errorItemReadOnly',
  offline: 'errorOffline',
  conflict: 'errorConflict',
  'item-not-found': 'errorItemNotFound',
  'calendar-not-found': 'errorCalendarNotFound',
  'invalid-item': 'errorInvalidItem',
  'partly-added': 'errorPartlyAdded',
  failed: 'errorFailed',
} as const

export type CalendarDataErrorCode = keyof typeof ERROR_MESSAGES

/** Schreiben ist misslungen; `message` ist für den User gedacht, `detail` für die Fehlersuche */
export class CalendarDataError extends Error {
  constructor(
    readonly code: CalendarDataErrorCode,
    readonly detail: string,
  ) {
    super(getMessage(ERROR_MESSAGES[code]))
    this.name = 'CalendarDataError'
  }
}

function toCalendarDataError(error: unknown): CalendarDataError {
  const text = error instanceof Error ? error.message : String(error)
  const [, code = '', detail = ''] = /^([a-z-]+)(?:: (.*))?$/s.exec(text) ?? []
  return code in ERROR_MESSAGES
    ? new CalendarDataError(code as CalendarDataErrorCode, detail)
    : new CalendarDataError('failed', text)
}

const writing = <T>(call: Promise<T>): Promise<T> =>
  call.catch((error: unknown) => {
    throw toCalendarDataError(error)
  })
const writingItem = (call: Promise<StoredItem>): Promise<Item> => writing(call).then(toItem)

/**
 * Legt einen Eintrag an. Fehler kommen als `CalendarDataError`. Eingeladene bekommen bei allen
 * drei Schreibfunktionen nur mit `notify` eine Mitteilung.
 */
export const addItem = (draft: ItemDraft, { notify = false }: NotifyOption = {}): Promise<Item> =>
  writingItem(api().addItem(toStored(draft) as StoredDraft, notify))

/** Legt alle Einträge an oder keinen; verständigt wird erst, wenn alle gespeichert sind */
export const addItems = (
  drafts: ItemDraft[],
  { notify = false }: NotifyOption = {},
): Promise<Item[]> =>
  writing(
    api().addItems(
      drafts.map((draft) => toStored(draft) as StoredDraft),
      notify,
    ),
  ).then((saved) => saved.map(toItem))

/**
 * Ändert nur die genannten Felder. Bei einem Vorkommen einer Serie bestimmt `scope`, ob die
 * Änderung nur dieses oder alle Vorkommen trifft; Zeiten verschieben dann die ganze Serie um
 * denselben Schritt. Fehler kommen als `CalendarDataError`.
 */
export const modifyItem = (
  ref: ItemRef,
  changes: ItemChanges,
  { scope = 'all', notify = false }: WriteOptions = {},
): Promise<Item> => writingItem(api().modifyItem(toRef(ref), toStored(changes), scope, notify))

/** Löscht den Eintrag, bei einer Serie nur dieses oder alle Vorkommen */
export const deleteItem = (
  ref: ItemRef,
  { scope = 'all', notify = false }: WriteOptions = {},
): Promise<void> => writing(api().deleteItem(toRef(ref), scope, notify))

/**
 * Bringt den Eintrag in einen anderen Kalender, in die andere Art (Aufgabe ↔ Termin) oder beides
 * und setzt dabei die genannten Felder. Betrifft immer die ganze Serie.
 */
export const moveItem = (
  ref: ItemRef,
  target: MoveTarget,
  changes: ItemChanges,
  { notify = false }: NotifyOption = {},
): Promise<Item> => writingItem(api().moveItem(toRef(ref), target, toStored(changes), notify))

/**
 * Holt die Fassung von vor dem Löschen, Umziehen oder Umwandeln zurück, samt allem, was
 * Linus-Kalender nicht kennt. `replacement` ist, was an die Stelle getreten ist; es verschwindet.
 */
export const restoreItem = (ref: ItemRef, replacement?: ItemRef): Promise<Item> =>
  writingItem(api().restoreItem(toRef(ref), replacement ? toRef(replacement) : null))

/** Auch ein ganzer Eintrag darf als Kennung dienen; über die Grenze gehen nur die drei Felder */
const toRef = ({ calendarId, id, recurrenceId }: ItemRef): ItemRef => ({
  calendarId,
  id,
  recurrenceId,
})

/** Ein Eintrag wurde angelegt, geändert oder gelöscht, gleich von wem */
export const onChange = (listener: (change: Change) => void) =>
  listen(api().onChange, ({ what, item }) => listener({ what, item: toItem(item) }))

/**
 * Der eine Eintrag, wie er heute im Kalender steht (K12.15); `null`: Es gibt ihn nicht (mehr).
 * Eine Serie ohne Vorkommen kommt als ihr nächstes Vorkommen, sonst als ihr letztes.
 */
export const lookUpItem = (ref: ItemRef): Promise<Item | null> =>
  api()
    .lookUpItem(toRef(ref))
    .then((found) => (found ? toItem(found) : null))

/** Die fälligen Erinnerungen, wie Thunderbird sie gemeldet hat; die neueste zuoberst (V139) */
export const getReminders = (): Promise<Item[]> =>
  api()
    .getReminders()
    .then((due) => due.map(toItem))

/** Verwirft die Erinnerung in Thunderbird */
export const dismissReminder = (ref: ItemRef): Promise<void> => api().dismissReminder(toRef(ref))

/** Eine Erinnerung wurde fällig oder fiel weg */
export const onReminder = (listener: () => void) => listen(api().onReminder, () => listener())

/** Liest die Einladung einer Mail mit Thunderbirds eigener Mechanik; der Zustand kommt aus dem Kalender */
export const readInvitation = (messageId: number, ics: string): Promise<Invitation> =>
  api()
    .readInvitation(messageId, ics)
    .then((read) => ({ ...read, item: toItem(read.item) }))

/**
 * Trägt die Einladung ein (oder ändert die Antwort) und schickt die Antwort an den Organisator.
 * Geht die Antwort nicht hinaus, bleibt der Kalender, wie er war (V146).
 */
export const answerInvitation = (
  messageId: number,
  ics: string,
  answer: Answer,
  calendarId: string,
): Promise<AnswerResult> => writing(api().answerInvitation(messageId, ics, answer, calendarId))

/** Absage: Termin entfernen. Antwort eines Eingeladenen: im Termin vermerken. */
export const applyInvitation = (messageId: number, ics: string): Promise<void> =>
  writing(api().applyInvitation(messageId, ics))

/** Trägt den Termin ein, ohne zu antworten */
export const saveInvitation = (messageId: number, ics: string, calendarId: string): Promise<void> =>
  writing(api().saveInvitation(messageId, ics, calendarId))

/** Ein Kalender kam dazu, verschwand, änderte Name, Farbe oder Zustand, oder wurde neu geladen */
export const onCalendarChange = (listener: (change: CalendarChange) => void) =>
  listen(api().onCalendarChange, listener)
