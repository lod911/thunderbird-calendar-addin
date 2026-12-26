// «Eintrag zeigen» von aussen (K12.15), Seite Linus-Kalender: Ein anderes Linus-Add-in nennt
// einen Eintrag; Linus-Kalender sucht ihn und zeigt ihn in seinem Tab. Gibt es ihn nicht, öffnet
// sich nichts. Keinem anderen Absender wird geantwortet.
import type { Item, ItemRef } from '../core/calendar/types'
import { isSibling } from '../core/settings/conversation'
import { parseShowItem, SHOW_ITEM, showPlace } from '../core/show/outside'

export interface ShowBridgeApi {
  /** Der Eintrag, wie er heute im Kalender steht; `null`: Es gibt ihn nicht (mehr) */
  lookUp(ref: ItemRef): Promise<Item | null>
  /** Holt den Kalender-Tab nach vorn: die Woche des Eintrags, er gewählt, sein Feld offen */
  showInCalendar(item: Item): Promise<void>
  /** Holt den Tab «Linus-Aufgaben» nach vorn: die Zeile der Aufgabe sichtbar, ihr Feld offen */
  showInTasks(item: Item): Promise<void>
}

async function show(api: ShowBridgeApi, message: unknown): Promise<{ handled: boolean }> {
  const wish = parseShowItem(message)
  if (!wish) return { handled: false }
  try {
    const item = await api.lookUp(wish.ref)
    if (!item) return { handled: false }
    if (showPlace(item, wish.target) === 'tasks') await api.showInTasks(item)
    else await api.showInCalendar(item)
    return { handled: true }
  } catch {
    return { handled: false }
  }
}

/** @returns `undefined`: keine Antwort; die Frage kam von fremder Seite oder gehört nicht hierher */
export function answerShowItem(
  api: ShowBridgeApi,
  message: unknown,
  senderId: string | undefined,
): Promise<{ handled: boolean }> | undefined {
  if (!isSibling(senderId)) return undefined
  if (typeof message !== 'object' || message === null) return undefined
  if ((message as { type?: unknown }).type !== SHOW_ITEM) return undefined
  return show(api, message)
}
