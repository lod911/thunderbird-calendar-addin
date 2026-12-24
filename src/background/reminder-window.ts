// Das Fenster der Erinnerungen (V77, V139): Es erscheint, sobald Thunderbird eine Erinnerung
// meldet, und nur solange die Übernahme eingeschaltet ist. Es gibt höchstens eines.
import { REMINDER_QUERY } from '../core/reminder/reminder'
import { CALENDAR_PAGE } from './calendar-space'

/** Grösse des Fensters; mehrere Erinnerungen stehen untereinander und lassen sich rollen */
export const REMINDER_WINDOW = { width: 400, height: 440 } as const

/** Der Teil von Thunderbird, den das Fenster braucht */
export interface ReminderWindowApi {
  isTakeoverOn(): Promise<boolean>
  /** Wie viele Erinnerungen gerade fällig sind */
  dueCount(): Promise<number>
  openWindow(options: {
    type: 'popup'
    url: string
    width: number
    height: number
  }): Promise<number>
  /** Holt das Fenster nach vorn. `false`: Es ist inzwischen zu. */
  raiseWindow(windowId: number): Promise<boolean>
  rememberedWindow(): Promise<number | null>
  rememberWindow(windowId: number): Promise<void>
}

async function show(api: ReminderWindowApi): Promise<void> {
  if (!(await api.isTakeoverOn())) return
  if ((await api.dueCount()) === 0) return
  const earlier = await api.rememberedWindow()
  if (earlier !== null && (await api.raiseWindow(earlier))) return
  const windowId = await api.openWindow({
    type: 'popup',
    url: CALENDAR_PAGE + REMINDER_QUERY,
    ...REMINDER_WINDOW,
  })
  await api.rememberWindow(windowId)
}

let running: Promise<void> = Promise.resolve()

/**
 * Zeigt das Fenster, wenn etwas fällig ist. Meldungen kurz nacheinander laufen der Reihe nach,
 * damit nicht zwei Fenster aufgehen.
 */
export function showReminders(api: ReminderWindowApi): Promise<void> {
  running = running.catch(() => {}).then(() => show(api))
  return running
}
