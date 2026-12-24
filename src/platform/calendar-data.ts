// Dünne Hülle um das Experiment calendarData (src/experiment/calendar-data.js).
import type {
  Calendar,
  CalendarChange,
  CalendarItems,
  Change,
  TaskFilter,
} from '../core/calendar/types'

interface ApiEvent<T> {
  addListener(listener: (value: T) => void): void
  removeListener(listener: (value: T) => void): void
}

interface CalendarDataApi {
  listCalendars(): Promise<Calendar[]>
  getItems(startMs: number, endMs: number): Promise<CalendarItems[]>
  getTasks(filter: TaskFilter): Promise<CalendarItems[]>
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

/** Termine und Aufgaben mit Datum im Zeitraum, je Kalender; Serien als einzelne Vorkommen */
export const getItems = (startMs: number, endMs: number): Promise<CalendarItems[]> =>
  api().getItems(startMs, endMs)

/** Aufgaben ohne Rücksicht auf ihr Datum, auch die ungeplanten */
export const getTasks = (filter: TaskFilter): Promise<CalendarItems[]> => api().getTasks(filter)

/** Ein Eintrag wurde angelegt, geändert oder gelöscht, gleich von wem */
export const onChange = (listener: (change: Change) => void) => listen(api().onChange, listener)

/** Ein Kalender kam dazu, verschwand, änderte Name, Farbe oder Zustand, oder wurde neu geladen */
export const onCalendarChange = (listener: (change: CalendarChange) => void) =>
  listen(api().onCalendarChange, listener)
