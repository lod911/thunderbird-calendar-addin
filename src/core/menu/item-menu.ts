// Das Rechtsklick-Menü am Eintrag (V36): was es anbietet und was die Befehle am Eintrag ändern.
import { writableCalendars } from '../calendar/choice'
import type { Item, ItemChanges, ItemType, MoveTarget } from '../calendar/types'
import type { Translate } from '../format/format'
import {
  type DraftContext,
  draftChanges,
  draftOf,
  normalized,
  withStartDay,
  withType,
} from '../panel/draft'
import { SHIFT_KEYS, type ShiftKey, shiftDay, shiftLabel } from '../shift/shift'
import { minutesOfDay } from '../time/days'

export type ItemCommand =
  | { id: 'convert'; type: ItemType }
  | { id: 'toggle' }
  | { id: 'shift'; key: ShiftKey }
  | { id: 'edit' }

export interface MenuEntry {
  command: ItemCommand
  label: string
  icon: 'cal' | 'task' | 'check' | 'clock' | 'list'
}

export interface MenuGroup {
  label?: string
  entries: MenuEntry[]
}

export interface ItemMenu {
  title: string
  groups: MenuGroup[]
}

const otherType = (item: Item): ItemType => (item.type === 'task' ? 'event' : 'task')

/** Die Uhrzeit, die der Eintrag nach dem Verschieben hat; ohne Datum gilt der Standard der Art */
function shiftMinute(item: Item, { settings }: DraftContext): number | null {
  if (item.startMs !== null) return item.isAllDay ? null : minutesOfDay(item.startMs)
  const standard = item.type === 'task' ? settings.newTaskStart : settings.newEventStart
  return standard === 'allDay' ? null : standard
}

export function itemMenu(item: Item, context: DraftContext, t: Translate): ItemMenu {
  const isTask = item.type === 'task'
  const title = t(isTask ? 'menuTask' : 'menuEvent', item.title)
  if (item.isReadOnly) {
    return {
      title,
      groups: [{ entries: [{ command: { id: 'edit' }, label: t('menuShow'), icon: 'list' }] }],
    }
  }
  const type = otherType(item)
  const first: MenuEntry[] = []
  if (writableCalendars(context.calendars, type).length > 0) {
    first.push({
      command: { id: 'convert', type },
      label: t(isTask ? 'menuToEvent' : 'menuToTask'),
      icon: isTask ? 'cal' : 'task',
    })
  }
  if (isTask) {
    first.push({
      command: { id: 'toggle' },
      label: t(item.isCompleted ? 'taskReopen' : 'taskDone'),
      icon: 'check',
    })
  }
  const minute = shiftMinute(item, context)
  const groups: MenuGroup[] = [
    { entries: first },
    {
      label: t('panelShift'),
      entries: SHIFT_KEYS.map((key) => ({
        command: { id: 'shift', key },
        label: shiftLabel(key, minute, t),
        icon: 'clock',
      })),
    },
    { entries: [{ command: { id: 'edit' }, label: t('menuEdit'), icon: 'list' }] },
  ]
  return { title, groups: groups.filter((group) => group.entries.length > 0) }
}

/** Aufgabe und Termin ineinander umwandeln (E11); gilt bei einer Serie für alle Vorkommen */
export function conversionOf(
  item: Item,
  context: DraftContext,
): { target: MoveTarget; changes: ItemChanges } {
  const type = otherType(item)
  const draft = normalized(withType(draftOf(item), type, context), context)
  const { changes, calendarId } = draftChanges(draft)
  return { target: { type, ...(calendarId ? { calendarId } : {}) }, changes }
}

/** «Verschieben auf»: Der Tag ändert sich, Uhrzeit und Dauer bleiben */
export function shiftOf(item: Item, key: ShiftKey, context: DraftContext): ItemChanges {
  const day = shiftDay(key, item.startMs, context.nowMs)
  return draftChanges(normalized(withStartDay(draftOf(item), day, context), context)).changes
}
