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
import { getMessage } from './i18n'

interface ApiEvent<T> {
  addListener(listener: (value: T) => void): void
  removeListener(listener: (value: T) => void): void
}

interface CalendarDataApi {
  listCalendars(): Promise<Calendar[]>
  getItems(startMs: number, endMs: number, calendarIds?: string[]): Promise<CalendarItems[]>
  getTasks(filter: TaskFilter): Promise<CalendarItems[]>
  addItem(draft: ItemDraft, notify: boolean): Promise<Item>
  modifyItem(ref: ItemRef, changes: ItemChanges, scope: SeriesScope, notify: boolean): Promise<Item>
  deleteItem(ref: ItemRef, scope: SeriesScope, notify: boolean): Promise<void>
  moveItem(ref: ItemRef, target: MoveTarget, changes: ItemChanges, notify: boolean): Promise<Item>
  restoreItem(ref: ItemRef, replacement: ItemRef | null): Promise<Item>
  onChange: ApiEvent<Change>
  onCalendarChange: ApiEvent<CalendarChange>
}

const api = () => (messenger as unknown as { calendarData: CalendarDataApi }).calendarData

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
  calendarIds ? api().getItems(startMs, endMs, calendarIds) : api().getItems(startMs, endMs)

/** Aufgaben ohne Rücksicht auf ihr Datum, auch die ungeplanten */
export const getTasks = (filter: TaskFilter): Promise<CalendarItems[]> => api().getTasks(filter)

/** Die Kennwörter, mit denen das Experiment einen Fehler beim Schreiben meldet */
const ERROR_MESSAGES = {
  'calendar-read-only': 'errorCalendarReadOnly',
  'item-read-only': 'errorItemReadOnly',
  offline: 'errorOffline',
  conflict: 'errorConflict',
  'item-not-found': 'errorItemNotFound',
  'calendar-not-found': 'errorCalendarNotFound',
  'invalid-item': 'errorInvalidItem',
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

/**
 * Legt einen Eintrag an. Fehler kommen als `CalendarDataError`. Eingeladene bekommen bei allen
 * drei Schreibfunktionen nur mit `notify` eine Mitteilung.
 */
export const addItem = (draft: ItemDraft, { notify = false }: NotifyOption = {}): Promise<Item> =>
  writing(api().addItem(draft, notify))

/**
 * Ändert nur die genannten Felder. Bei einem Vorkommen einer Serie bestimmt `scope`, ob die
 * Änderung nur dieses oder alle Vorkommen trifft; Zeiten verschieben dann die ganze Serie um
 * denselben Schritt. Fehler kommen als `CalendarDataError`.
 */
export const modifyItem = (
  ref: ItemRef,
  changes: ItemChanges,
  { scope = 'all', notify = false }: WriteOptions = {},
): Promise<Item> => writing(api().modifyItem(toRef(ref), changes, scope, notify))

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
): Promise<Item> => writing(api().moveItem(toRef(ref), target, changes, notify))

/**
 * Holt die Fassung von vor dem Löschen, Umziehen oder Umwandeln zurück, samt allem, was
 * Linus-Kalender nicht kennt. `replacement` ist, was an die Stelle getreten ist; es verschwindet.
 */
export const restoreItem = (ref: ItemRef, replacement?: ItemRef): Promise<Item> =>
  writing(api().restoreItem(toRef(ref), replacement ? toRef(replacement) : null))

/** Auch ein ganzer Eintrag darf als Kennung dienen; über die Grenze gehen nur die drei Felder */
const toRef = ({ calendarId, id, recurrenceId }: ItemRef): ItemRef => ({
  calendarId,
  id,
  recurrenceId,
})

/** Ein Eintrag wurde angelegt, geändert oder gelöscht, gleich von wem */
export const onChange = (listener: (change: Change) => void) => listen(api().onChange, listener)

/** Ein Kalender kam dazu, verschwand, änderte Name, Farbe oder Zustand, oder wurde neu geladen */
export const onCalendarChange = (listener: (change: CalendarChange) => void) =>
  listen(api().onCalendarChange, listener)
