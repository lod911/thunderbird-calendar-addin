// Die Erinnerung (V40, V77, V139): Was ihr Fenster zu einem fälligen Eintrag anbietet. Wann
// etwas fällig ist, weiss Thunderbird; hier läuft kein eigener Zeitgeber.
import type { Item } from '../calendar/types'
import type { Translate } from '../format/format'
import type { DraftContext } from '../panel/draft'
import { quickShiftMinute } from '../shift/quick-shift'
import { SHIFT_KEYS, type ShiftKey, shiftLabel } from '../shift/shift'
import { startOfDay } from '../time/days'

export interface ReminderShift {
  key: ShiftKey
  label: string
}

/** Das Fenster der Erinnerungen ist dieselbe Seite wie der Kalender, mit diesem Anhang */
export const REMINDER_QUERY = '?reminders=1'
export const isReminderRequest = (search: string): boolean =>
  new URLSearchParams(search).get('reminders') === '1'

/** Die drei Verschiebe-Knöpfe mit ihrer Uhrzeit (V126); keine in einem Kalender nur zum Lesen */
export function reminderShifts(item: Item, context: DraftContext, t: Translate): ReminderShift[] {
  if (item.isReadOnly) return []
  const minute = quickShiftMinute(item, context.settings)
  return SHIFT_KEYS.map((key) => ({ key, label: shiftLabel(key, minute, t) }))
}

export const canComplete = (item: Item): boolean =>
  item.type === 'task' && !item.isCompleted && !item.isReadOnly

/**
 * Wo «Öffnen» den Eintrag zeigt: Heutiges und Überfälliges im Bereich Heute, Späteres (Vorlauf
 * «1 Tag vorher») im Bereich Planen in seiner Woche.
 */
export const openArea = (item: Item, nowMs: number): 'today' | 'plan' =>
  item.startMs !== null && startOfDay(item.startMs) > startOfDay(nowMs) ? 'plan' : 'today'
