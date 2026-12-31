// Die Übernahme von Thunderbirds Kalender im Hintergrund: ein- und ausschalten, und jeden Wunsch
// an den alten Kalender an seinen Ort in Linus-Kalender führen (V180, V182).
import type { ItemRef } from '../core/calendar/types'
import type { TabCommandRun } from '../core/commands/request'
import type { MailRequest } from '../core/mail/request'
import type { OldTasksTarget } from '../core/settings/settings'
import { routeOf } from '../core/takeover/route'
import { NOT_TAKEN_OVER, type TakeoverState } from '../core/takeover/state'

export interface TakeoverApi {
  takeOver(): Promise<TakeoverState>
  release(): Promise<unknown>
  /** Fertig, sobald die Knöpfe der Bereichsleiste stehen: Ohne sie öffnet sich keine Lasche */
  spacesReady(): Promise<unknown>
  /** Holt den Kalender-Tab nach vorn, oder öffnet ihn im Hintergrund, wenn das Fenster keinen hat */
  openTab(windowId: number | null, isBackground: boolean): Promise<void>
  /** Dasselbe für den Tab «Linus-Aufgaben» */
  openTasksTab(windowId: number | null, isBackground: boolean): Promise<void>
  /** Wohin der alte Aufgaben-Tab führt: so steht es in den Einstellungen */
  oldTasksTab(): Promise<OldTasksTarget>
  runInTab(run: TabCommandRun, windowId: number | null): Promise<void>
  /** Zeigt den Eintrag in seiner Woche, gewählt, mit offenem Feld */
  showItem(ref: ItemRef, startMs: number | null, windowId: number | null): Promise<void>
  openMailWindow(request: MailRequest): Promise<void>
  /** Hält für den Kalender-Tab fest, ob die Übernahme gilt und was ihr fehlt */
  remember(state: TakeoverState): Promise<void>
  warn(text: string, detail?: unknown): void
}

export async function followRequest(api: TakeoverApi, request: unknown): Promise<void> {
  // Lässt sich die Einstellung nicht lesen, gilt die Vorgabe: Es geht nie ein altes Fenster auf
  const route = routeOf(request, await api.oldTasksTab().catch(() => 'plan' as const))
  try {
    // Beim Start stellt Thunderbird alte Laschen wieder her, bevor die Knöpfe angelegt sind
    if (route.to !== 'mail') await api.spacesReady()
    if (route.to === 'tab') {
      if (route.isUnknown) api.warn('Unbekannter Wunsch an den alten Kalender', request)
      await api.openTab(route.windowId, route.isBackground)
    } else if (route.to === 'tasks') {
      await api.openTasksTab(route.windowId, route.isBackground)
    } else if (route.to === 'command') {
      await api.runInTab(route.run, route.windowId)
    } else if (route.to === 'item') {
      await api.showItem(route.ref, route.startMs, route.windowId)
    } else {
      await api.openMailWindow({ messageId: route.messageId, type: route.type })
    }
  } catch (error) {
    api.warn('Wunsch an den alten Kalender nicht erfüllt', error)
  }
}

/** Schaltet die Übernahme ein oder aus und liefert, was nun gilt */
export async function applyTakeover(api: TakeoverApi, isWanted: boolean): Promise<TakeoverState> {
  let state = NOT_TAKEN_OVER
  if (isWanted) {
    state = await api.takeOver().catch((error: unknown) => ({
      ...NOT_TAKEN_OVER,
      missing: [error instanceof Error ? error.message : String(error)],
    }))
  } else {
    await api.release()
  }
  await api.remember(state)
  return state
}
