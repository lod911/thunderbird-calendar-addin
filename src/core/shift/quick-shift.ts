// «Verschieben auf» ausserhalb des seitlichen Feldes (V126): im Rechtsklick-Menü, im Bereich
// Heute, in der Erinnerung und im Befehlsmenü. Dort setzen die Knöpfe auch die Uhrzeit.
import type { Item, ItemChanges } from '../calendar/types'
import {
  type DraftContext,
  draftChanges,
  draftOf,
  normalized,
  withAllDay,
  withStartDay,
  withStartMinute,
} from '../panel/draft'
import type { Settings } from '../settings/settings'
import { type ShiftKey, shiftDay } from './shift'

/**
 * Die Uhrzeit, die im Knopf steht und auf die er setzt: jene aus «Neue Aufgabe beginnt», bei
 * Aufgaben und Terminen. `null`: Der Knopf steht ohne Uhrzeit, weil der Eintrag ganztägig ist
 * oder die Einstellung auf «Ganztägig» steht.
 */
export function quickShiftMinute(
  item: Item,
  settings: Pick<Settings, 'newTaskStart'>,
): number | null {
  if (item.startMs !== null && item.isAllDay) return null
  return settings.newTaskStart === 'allDay' ? null : settings.newTaskStart
}

/** Der Tag ändert sich, die Dauer bleibt; die Uhrzeit ist jene aus dem Knopf */
export function quickShift(item: Item, key: ShiftKey, context: DraftContext): ItemChanges {
  const minute = quickShiftMinute(item, context.settings)
  const day = shiftDay(key, item.startMs, context.nowMs)
  let draft = withStartDay(draftOf(item), day, context)
  if (minute !== null) draft = withStartMinute(withAllDay(draft, false, context), minute)
  // Ohne Uhrzeit im Knopf behält der Eintrag seine eigene; ohne Datum wird er ganztägig
  else if (item.startMs === null) draft = withAllDay(draft, true, context)
  return draftChanges(normalized(draft, context)).changes
}
