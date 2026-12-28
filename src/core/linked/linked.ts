// Verknüpfte Termine: Aus den Vorschlägen von «Zeit finden» werden provisorische Termine mit
// denselben Angaben und derselben Kennung; später lassen sie sich gemeinsam ändern.
import type { Item, ItemChanges, ItemDraft } from '../calendar/types'
import type { Slot } from '../find-time/slots'
import { appliedTo, type Draft, type DraftChanges, draftChanges } from '../panel/draft'
import { startOfDay } from '../time/days'
import { addDays } from '../time/week'

type Times = Pick<ItemDraft, 'startMs' | 'endMs' | 'isAllDay'>

/** Nur mit Datum vorgeschlagen heisst ganztägig; «nur Startzeit» behält die Dauer des Vorschlags */
function timesOf({ startMs, endMs, shape }: Slot): Times {
  if (shape !== 'date') return { startMs, endMs, isAllDay: false }
  const day = startOfDay(startMs)
  return { startMs: day, endMs: addDays(day, 1), isAllDay: true }
}

export const bookDrafts = (entry: ItemDraft, slots: Slot[], linkId: string): ItemDraft[] =>
  slots.map((slot) => ({ ...entry, ...timesOf(slot), linkId, isProvisional: true }))

/** Der Termin entstand aus diesem Vorschlag und steht noch an seinem Ort */
export const isBookedAs = (slot: Slot, item: Item): boolean =>
  slot.linkId !== undefined && item.linkId === slot.linkId && item.startMs === timesOf(slot).startMs

export const sameItem = (a: Item, b: Item): boolean =>
  a.id === b.id && a.calendarId === b.calendarId

/** Was jeder Termin der Gruppe für sich behält */
const OWN: ReadonlySet<string> = new Set<keyof ItemChanges>([
  'startMs',
  'endMs',
  'isAllDay',
  'repeat',
  'repeatUntilMs',
  'repeatRule',
])

/** Ob «Speichern» fragt, wie weit die Änderung reicht. Umgewandelt wird immer nur der eine. */
export const concernsGroup = ({ changes, calendarId, type }: DraftChanges): boolean =>
  type === null && (calendarId !== null || Object.keys(changes).some((key) => !OWN.has(key)))

export interface GroupStep {
  item: Item
  changes: ItemChanges
  /** Der Termin zieht in diesen Kalender um */
  calendarId: string | null
}

/**
 * «Alle verknüpften»: Alle Angaben des bearbeiteten Termins gehen auf die ganze Gruppe über,
 * auch die nicht geänderten; Abweichungen der anderen gehen verloren. Der bearbeitete zuerst.
 */
export function groupSteps(draft: Draft, group: Item[]): GroupStep[] {
  const { item } = draft
  if (!item) throw new Error('groupSteps braucht einen bestehenden Termin')
  const others = group.filter((other) => !sameItem(other, item))
  return [draft, ...others.map((other) => appliedTo(draft, other))].flatMap((each) => {
    const { changes, calendarId } = draftChanges(each)
    const isSame = calendarId === null && Object.keys(changes).length === 0
    return isSame ? [] : [{ item: each.item ?? item, changes, calendarId }]
  })
}
