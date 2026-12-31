// Loslass-Regel «Wo man loslässt, entscheidet»: was ein Ziel beim Ziehen aus einem Eintrag macht.
import { isBusy } from '../calendar/busy'
import type { Item, ItemChanges } from '../calendar/types'
import { describeWhen, formatMinutes, formatTime, type Translate } from '../format/format'
import { isBar, isScheduled } from '../layout/day-grid'
import type { DefaultStart } from '../settings/settings'
import {
  addClock,
  atMinutes,
  clockLength,
  dayDiff,
  MINUTE_MS,
  MINUTES_PER_DAY,
  minutesOfDay,
  startOfDay,
} from '../time/days'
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

/**
 * Dauer in Minuten nach der Uhr, die der Eintrag auf einer Uhrzeit bekommt. Ein Termin mit Uhrzeit
 * behält seine Dauer, auch über mehrere Tage: Ziehen kürzt nie still.
 */
export function dropDuration(item: Item): number {
  const fallback = item.type === 'task' ? TASK_MINUTES : EVENT_MINUTES
  if (!isScheduled(item) || item.isAllDay) return fallback
  const minutes = Math.round(clockLength(item.startMs, item.endMs) / MINUTE_MS)
  return minutes > 0 ? minutes : fallback
}

/** Das Ende des Eintrags, wenn er um `startMs` beginnt */
export const dropEnd = (item: Item, startMs: number): number =>
  addClock(startMs, dropDuration(item) * MINUTE_MS)

/** Der späteste Beginn im Raster: So endet der Eintrag noch am selben Tag, wenn er das kann */
export const lastStartMinute = (durationMinutes: number): number =>
  MINUTES_PER_DAY - (durationMinutes < MINUTES_PER_DAY ? durationMinutes : SNAP_MINUTES)

const defaultStart = (item: Item, defaults: DropDefaults): DefaultStart =>
  item.type === 'task' ? defaults.taskStart : defaults.eventStart

/**
 * So viele Tage belegt der Eintrag in der Zeile «ganztägig». Ganztägiges behält seine Länge; ein
 * Termin mit Uhrzeit ab 24 Stunden zählt jeden Tag, den er berührt.
 */
function allDayLength(item: Item): number {
  if (!isScheduled(item)) return 1
  if (item.isAllDay) return Math.max(1, dayDiff(item.endMs, item.startMs))
  if (!isBar(item)) return 1
  return dayDiff(item.endMs - 1, item.startMs) + 1
}

function onDay(item: Item, dayMs: number, defaults: DropDefaults, grabDays: number): ItemChanges {
  if (isScheduled(item) && item.isAllDay) {
    const startMs = addDays(dayMs, -grabDays)
    return { startMs, endMs: addDays(startMs, allDayLength(item)) }
  }
  if (isScheduled(item)) {
    const startMs = atMinutes(addDays(dayMs, -grabDays), minutesOfDay(item.startMs))
    return { startMs, endMs: addClock(startMs, clockLength(item.startMs, item.endMs)) }
  }
  const start = defaultStart(item, defaults)
  if (start === 'allDay') return { isAllDay: true, startMs: dayMs, endMs: addDays(dayMs, 1) }
  const startMs = atMinutes(dayMs, start)
  return { isAllDay: false, startMs, endMs: dropEnd(item, startMs) }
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
      return { isAllDay: false, startMs, endMs: dropEnd(item, startMs) }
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

function labelText(item: Item, target: DropTarget, defaults: DropDefaults, t: Translate): string {
  switch (target.kind) {
    case 'time':
      return ''
    case 'allday':
      return t('allDay')
    case 'mini':
      return t('dropPickDay')
    case 'miniday':
      return t('dropPickTime')
    case 'backlog':
      return item.type === 'task' ? t('whenUnscheduled') : ''
    default: {
      if (isScheduled(item)) return item.isAllDay ? t('allDay') : formatTime(item.startMs)
      if (target.kind === 'daycol') return t('dropPickTime')
      const start = defaultStart(item, defaults)
      return start === 'allDay' ? t('allDay') : formatMinutes(start)
    }
  }
}

/** Zusatz zum Titel im Etikett am Mauszeiger */
export function dropLabel(
  item: Item,
  target: DropTarget | null,
  defaults: DropDefaults,
  t: Translate,
): string {
  const text = target ? labelText(item, target, defaults, t) : ''
  return text && ` · ${text}`
}

/** Termine, die zwischen `startMs` und `endMs` liegen; `moving` selbst zählt nicht */
export function overlapping(items: Item[], moving: Item, startMs: number, endMs: number): Item[] {
  const self = itemKey(moving)
  return items
    .filter(
      (other) =>
        isBusy(other) &&
        isScheduled(other) &&
        itemKey(other) !== self &&
        other.startMs < endMs &&
        other.endMs > startMs,
    )
    .sort((a, b) => (a.startMs ?? 0) - (b.startMs ?? 0))
}

/** Meldung nach einer Änderung der Zeit */
export function describeChange(item: Item, changes: ItemChanges, t: Translate): string {
  const next = { ...item, ...changes }
  if (next.startMs === null) return t('toastUnplanned', item.title)
  return t(item.startMs === null ? 'toastPlanned' : 'toastMoved', describeWhen(next, t))
}
