// Loslass-Regel «Wo man loslässt, entscheidet»: was ein Ziel beim Ziehen aus einem Eintrag macht.
import type { Item, ItemChanges } from '../calendar/types'
import { describeWhen, formatMinutes, formatTime } from '../format/format'
import { isBar, isScheduled } from '../layout/day-grid'
import type { DefaultStart } from '../settings/settings'
import { atMinutes, dayDiff, MINUTE_MS, minutesOfDay, startOfDay } from '../time/days'
import { addDays } from '../time/week'
import { itemKey } from '../view-cache/view-cache'

export const SNAP_MINUTES = 15
export const snapMinutes = (minutes: number): number =>
  Math.round(minutes / SNAP_MINUTES) * SNAP_MINUTES

export interface DropDefaults {
  eventStart: DefaultStart
  taskStart: DefaultStart
}

export type DropTarget =
  /** Eine Uhrzeit im Raster */
  | { kind: 'time'; dayMs: number; minute: number }
  /** Die Zeile «ganztägig» */
  | { kind: 'allday'; dayMs: number }
  /** Ein Tag: Kopf der Woche oder der Tagesspalte, Zelle im Monat */
  | { kind: 'day'; dayMs: number }
  /** Die Liste einer Tagesspalte */
  | { kind: 'daycol'; dayMs: number }
  | { kind: 'backlog' }
  /** Die Monatsleiste als Ganzes und ein einzelner Tag darin */
  | { kind: 'mini' }
  | { kind: 'miniday'; dayMs: number }

export type DropResult =
  | { changes: ItemChanges }
  /** Es fehlt noch eine Angabe: Das Overlay «Wann?» fragt nach Tag («months») oder Zeit («day») */
  | { pick: 'months' | 'day'; dayMs: number | null }

const EVENT_MINUTES = 60
const TASK_MINUTES = 30

/** Dauer in Minuten, die der Eintrag auf einer Uhrzeit bekommt */
export function dropDuration(item: Item): number {
  const fallback = item.type === 'task' ? TASK_MINUTES : EVENT_MINUTES
  if (!isScheduled(item) || isBar(item)) return fallback
  const minutes = Math.round((item.endMs - item.startMs) / MINUTE_MS)
  return minutes > 0 ? minutes : fallback
}

const defaultStart = (item: Item, defaults: DropDefaults): DefaultStart =>
  item.type === 'task' ? defaults.taskStart : defaults.eventStart

/** Ganztägige Einträge behalten ihre Länge in Tagen */
const allDayLength = (item: Item): number =>
  item.isAllDay && isScheduled(item) ? Math.max(1, dayDiff(item.endMs, item.startMs)) : 1

function onDay(item: Item, dayMs: number, defaults: DropDefaults, grabDays: number): ItemChanges {
  if (isScheduled(item) && item.isAllDay) {
    const startMs = addDays(dayMs, -grabDays)
    return { startMs, endMs: addDays(startMs, allDayLength(item)) }
  }
  if (isScheduled(item)) {
    const startMs = atMinutes(dayMs, minutesOfDay(item.startMs))
    return { startMs, endMs: startMs + (item.endMs - item.startMs) }
  }
  const start = defaultStart(item, defaults)
  if (start === 'allDay') return { isAllDay: true, startMs: dayMs, endMs: addDays(dayMs, 1) }
  const startMs = atMinutes(dayMs, start)
  return { isAllDay: false, startMs, endMs: startMs + dropDuration(item) * MINUTE_MS }
}

function changesFor(
  item: Item,
  target: Exclude<DropTarget, { kind: 'mini' | 'miniday' }>,
  defaults: DropDefaults,
  grabDays: number,
): ItemChanges | null {
  switch (target.kind) {
    case 'time': {
      const startMs = atMinutes(target.dayMs, target.minute)
      return { isAllDay: false, startMs, endMs: startMs + dropDuration(item) * MINUTE_MS }
    }
    case 'allday': {
      const startMs = addDays(startOfDay(target.dayMs), -grabDays)
      return { isAllDay: true, startMs, endMs: addDays(startMs, allDayLength(item)) }
    }
    case 'backlog':
      return item.type === 'task' ? { isAllDay: false, startMs: null, endMs: null } : null
    default:
      return onDay(item, startOfDay(target.dayMs), defaults, grabDays)
  }
}

/**
 * Was das Loslassen auf `target` bewirkt. `grabDays`: am wievielten Tag ein mehrtägiger Eintrag
 * gegriffen wurde (0 = am ersten). `null`: Es ändert sich nichts.
 */
export function applyDrop(
  item: Item,
  target: DropTarget,
  defaults: DropDefaults,
  grabDays = 0,
): DropResult | null {
  if (target.kind === 'mini') return { pick: 'months', dayMs: null }
  if (target.kind === 'miniday') return { pick: 'day', dayMs: startOfDay(target.dayMs) }
  if (target.kind === 'daycol' && !isScheduled(item)) {
    return { pick: 'day', dayMs: startOfDay(target.dayMs) }
  }
  const changes = changesFor(item, target, defaults, grabDays)
  if (!changes) return null
  const isSame = (Object.keys(changes) as (keyof ItemChanges)[]).every(
    (key) => item[key] === changes[key],
  )
  return isSame ? null : { changes }
}

/** Zusatz zum Titel im Etikett am Mauszeiger */
export function dropLabel(item: Item, target: DropTarget | null, defaults: DropDefaults): string {
  if (!target) return ''
  switch (target.kind) {
    case 'time':
      return ''
    case 'allday':
      return ' · ganztägig'
    case 'mini':
      return ' · Tag wählen'
    case 'miniday':
      return ' · Zeit wählen'
    case 'backlog':
      return item.type === 'task' ? ' · ungeplant' : ''
    default: {
      if (isScheduled(item)) {
        return item.isAllDay ? ' · ganztägig' : ` · ${formatTime(item.startMs)}`
      }
      if (target.kind === 'daycol') return ' · Zeit wählen'
      const start = defaultStart(item, defaults)
      return start === 'allDay' ? ' · ganztägig' : ` · ${formatMinutes(start)}`
    }
  }
}

/** Termine, die zwischen `startMs` und `endMs` liegen; `moving` selbst zählt nicht */
export function overlapping(items: Item[], moving: Item, startMs: number, endMs: number): Item[] {
  const self = itemKey(moving)
  return items
    .filter(
      (other) =>
        other.type === 'event' &&
        isScheduled(other) &&
        !isBar(other) &&
        itemKey(other) !== self &&
        other.startMs < endMs &&
        other.endMs > startMs,
    )
    .sort((a, b) => (a.startMs ?? 0) - (b.startMs ?? 0))
}

/** Meldung nach einer Änderung der Zeit */
export function describeChange(item: Item, changes: ItemChanges): string {
  const next = { ...item, ...changes }
  if (next.startMs === null) return `Wieder ungeplant: ${item.title}`
  return `${item.startMs === null ? 'Geplant auf' : 'Verschoben auf'} ${describeWhen(next)}`
}
