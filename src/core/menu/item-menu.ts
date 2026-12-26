// Das Rechtsklick-Menü am Eintrag (V36): was es anbietet und was die Befehle am Eintrag ändern.
import { writableCalendars } from '../calendar/choice'
import type { Item, ItemChanges, ItemType, MoveTarget } from '../calendar/types'
import type { Translate } from '../format/format'
import { type DraftContext, draftChanges, draftOf, normalized, withType } from '../panel/draft'
import { quickShiftMinute } from '../shift/quick-shift'
import { SHIFT_KEYS, type ShiftKey, shiftLabel } from '../shift/shift'

export type ItemCommand =
  | { id: 'convert'; type: ItemType }
  | { id: 'toggle' }
  | { id: 'shift'; key: ShiftKey }
  | { id: 'edit' }
  /** Zeigt das Duplikat im seitlichen Feld; geschrieben wird es erst beim Speichern */
  | { id: 'duplicate' }
  /** Aus dem Tab der Aufgaben: holt den Kalender-Tab nach vorn und zeigt dort den Tag */
  | { id: 'showInCalendar' }
  | { id: 'delete' }

export interface MenuEntry {
  command: ItemCommand
  label: string
  icon: 'cal' | 'task' | 'check' | 'clock' | 'list' | 'copy' | 'trash'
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

/** Was der Ort des Menüs über die Befehle am Eintrag hinaus anbietet */
export interface MenuPlace {
  /** Der Tab der Aufgaben: Ein Eintrag mit Termin lässt sich im Kalender zeigen */
  showsInCalendar?: boolean
}

/** «Im Kalender zeigen» gibt es nur für einen Eintrag, der im Kalender einen Tag hat */
export const canShowInCalendar = (item: Item, place: MenuPlace): boolean =>
  place.showsInCalendar === true && (item.endMs ?? item.startMs) !== null

export function itemMenu(
  item: Item,
  context: DraftContext,
  t: Translate,
  place: MenuPlace = {},
): ItemMenu {
  const isTask = item.type === 'task'
  const title = t(isTask ? 'menuTask' : 'menuEvent', item.title)
  const show: MenuEntry[] = canShowInCalendar(item, place)
    ? [{ command: { id: 'showInCalendar' }, label: t('tasksShowInCalendar'), icon: 'cal' }]
    : []
  if (item.isReadOnly) {
    return {
      title,
      groups: [
        { entries: [{ command: { id: 'edit' }, label: t('menuShow'), icon: 'list' }, ...show] },
      ],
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
  const minute = quickShiftMinute(item, context.settings)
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
    {
      entries: [
        { command: { id: 'edit' }, label: t('menuEdit'), icon: 'list' },
        { command: { id: 'duplicate' }, label: t('menuDuplicate'), icon: 'copy' },
        ...show,
      ],
    },
    { entries: [{ command: { id: 'delete' }, label: t('buttonDelete'), icon: 'trash' }] },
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
