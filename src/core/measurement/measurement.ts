// Messung der Testfassung: wie lange Thunderbird braucht, um einen Zeitraum aus jedem
// Kalender zu lesen. Sie zeigt, welcher Kalender bremst und woran es liegen kann.
import type { Calendar, CalendarItems, TaskFilter } from '../calendar/types'

export interface MeasurementSource {
  listCalendars(): Promise<Calendar[]>
  getItems(startMs: number, endMs: number, calendarIds?: string[]): Promise<CalendarItems[]>
  getTasks(filter: TaskFilter): Promise<CalendarItems[]>
}

export interface MeasurementRow {
  calendarId: string
  name: string
  type: string
  /** Einträge im Zeitraum */
  items: number
  /** davon Vorkommen einer Serie */
  occurrences: number
  /** offene Aufgaben des Kalenders, ohne Rücksicht auf den Zeitraum */
  openTasks: number
  durationMs: number
  error: string | null
}

/** Liest den Zeitraum je Kalender nacheinander, damit die Zeiten einander nicht verfälschen */
export async function measureCalendars(
  source: MeasurementSource,
  startMs: number,
  endMs: number,
): Promise<MeasurementRow[]> {
  const calendars = (await source.listCalendars()).filter((calendar) => !calendar.isDisabled)
  const tasks = await source.getTasks('open')
  const rows: MeasurementRow[] = []
  for (const calendar of calendars) {
    const [reading] = await source.getItems(startMs, endMs, [calendar.id])
    const items = reading?.items ?? []
    rows.push({
      calendarId: calendar.id,
      name: calendar.name,
      type: calendar.type,
      items: items.length,
      occurrences: items.filter((item) => item.recurrenceId !== null).length,
      openTasks: tasks.find((entry) => entry.calendarId === calendar.id)?.items.length ?? 0,
      durationMs: Math.round(reading?.durationMs ?? 0),
      error: reading ? reading.error : 'calendar-not-found',
    })
  }
  return rows
}
