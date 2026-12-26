// Die Übernahme meldet, was Thunderbirds eigenen Kalender öffnen wollte. Hier steht, wohin jeder
// dieser Wünsche in Linus-Kalender führt (V180). Unbekanntes holt den Kalender-Tab nach vorn:
// Es geht nie ein altes Fenster auf und nichts verloren.
import type { ItemRef, ItemType } from '../calendar/types'
import type { TabCommandRun } from '../commands/request'
import type { OldTasksTarget } from '../settings/settings'

export type Route =
  | {
      to: 'tab'
      windowId: number | null
      /** Der Tab entsteht, ohne nach vorn zu kommen: Ersatz für einen wiederhergestellten alten */
      isBackground: boolean
      isUnknown: boolean
    }
  /** Der Tab «Linus-Aufgaben»; im Hintergrund wie beim Kalender-Tab */
  | { to: 'tasks'; windowId: number | null; isBackground: boolean }
  | { to: 'command'; windowId: number | null; run: TabCommandRun }
  | { to: 'item'; windowId: number | null; ref: ItemRef; startMs: number | null }
  | { to: 'mail'; messageId: number; type: ItemType }

const typeOf = (value: unknown): ItemType | null =>
  value === 'event' || value === 'task' ? value : null

/** @param oldTasksTab wohin der alte Aufgaben-Tab führt: so steht es in den Einstellungen */
export function routeOf(request: unknown, oldTasksTab: OldTasksTarget = 'plan'): Route {
  const fields = typeof request === 'object' && request !== null ? request : {}
  const { kind, type, isBackground, calendarId, id, recurrenceId, startMs, messageId } =
    fields as Record<string, unknown>
  const windowId = Number.isInteger((fields as { windowId?: unknown }).windowId)
    ? ((fields as { windowId: number }).windowId as number)
    : null
  const tab = (isUnknown: boolean): Route => ({
    to: 'tab',
    windowId,
    isBackground: !isUnknown && isBackground === true,
    isUnknown,
  })
  const itemType = typeOf(type)
  if (kind === 'calendarTab') return tab(false)
  if (kind === 'tasksTab') {
    if (oldTasksTab === 'tasks')
      return { to: 'tasks', windowId, isBackground: isBackground === true }
    return isBackground === true ? tab(false) : { to: 'command', windowId, run: { kind: 'tasks' } }
  }
  if (kind === 'newItem' && itemType) {
    return { to: 'command', windowId, run: { kind: 'new', type: itemType } }
  }
  if (kind === 'openItem' && typeof calendarId === 'string' && typeof id === 'string') {
    return {
      to: 'item',
      windowId,
      ref: { calendarId, id, recurrenceId: typeof recurrenceId === 'string' ? recurrenceId : null },
      startMs: typeof startMs === 'number' ? startMs : null,
    }
  }
  if (kind === 'fromMail' && itemType && Number.isInteger(messageId)) {
    return { to: 'mail', messageId: messageId as number, type: itemType }
  }
  return tab(true)
}
