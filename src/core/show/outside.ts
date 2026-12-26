// «Eintrag zeigen» von aussen (K12.15): Ein anderes Linus-Add-in nennt einen Eintrag, etwa einen
// Treffer seiner Suche, und Linus-Kalender zeigt ihn. Frage: { type: 'showItem', calendarId, id,
// recurrenceId?, target? }; Antwort: { handled }.
import type { Item, ItemRef } from '../calendar/types'

export const SHOW_ITEM = 'showItem'

/** Wo gezeigt wird: im Kalender-Tab oder im Tab «Linus-Aufgaben» */
export type ShowTarget = 'calendar' | 'tasks'

export interface ShowItemWish {
  ref: ItemRef
  /** `null`: Linus-Kalender entscheidet nach der Art des Eintrags */
  target: ShowTarget | null
}

const isText = (value: unknown): value is string => typeof value === 'string' && value !== ''

/** `null`: Die Frage passt nicht zum Vertrag */
export function parseShowItem(message: unknown): ShowItemWish | null {
  if (typeof message !== 'object' || message === null) return null
  const {
    type,
    calendarId,
    id,
    recurrenceId = null,
    target = null,
  } = message as Record<string, unknown>
  if (type !== SHOW_ITEM || !isText(calendarId) || !isText(id)) return null
  if (recurrenceId !== null && !isText(recurrenceId)) return null
  if (target !== null && target !== 'calendar' && target !== 'tasks') return null
  return { ref: { calendarId, id, recurrenceId }, target }
}

/**
 * Ohne Wunsch stehen Termine im Kalender-Tab und Aufgaben im Tab «Linus-Aufgaben». Was am
 * gewünschten Ort nicht stehen kann, geht an den anderen: Ein Termin steht in keiner
 * Aufgabentabelle, eine Aufgabe ohne Datum in keiner Woche.
 */
export function showPlace(item: Item, target: ShowTarget | null): ShowTarget {
  if (item.type === 'event') return 'calendar'
  return target === 'calendar' && (item.endMs ?? item.startMs) !== null ? 'calendar' : 'tasks'
}
