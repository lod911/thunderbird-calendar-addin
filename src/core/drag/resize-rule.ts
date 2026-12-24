// Dauer ziehen: am unteren Rand eines Blocks (Uhrzeit) und am rechten Rand eines Balkens (Tage).
import type { Item, ItemChanges } from '../calendar/types'
import { describeWhen, formatDuration, type Translate } from '../format/format'
import { isScheduled } from '../layout/day-grid'
import { atMinutes, MINUTE_MS, MINUTES_PER_DAY, startOfDay } from '../time/days'
import { addDays } from '../time/week'
import { SNAP_MINUTES, snapMinutes } from './drop-rule'

/**
 * Neues Ende, wenn der untere Rand auf `endMinute` des Tages `dayMs` gezogen wird; ohne Angabe
 * ist das der Tag, an dem der Eintrag beginnt. `null`: Es ändert sich nichts.
 */
export function resizeTime(item: Item, endMinute: number, dayMs?: number): ItemChanges | null {
  if (!isScheduled(item)) return null
  const day = startOfDay(dayMs ?? item.startMs)
  const wanted = atMinutes(day, Math.min(MINUTES_PER_DAY, snapMinutes(endMinute)))
  const endMs = Math.max(item.startMs + SNAP_MINUTES * MINUTE_MS, wanted)
  return endMs === item.endMs ? null : { endMs }
}

/** Neues Ende eines ganztägigen Eintrags, der bis und mit `dayMs` dauern soll */
export function resizeDays(item: Item, dayMs: number): ItemChanges | null {
  if (!isScheduled(item)) return null
  const lastDay = Math.max(startOfDay(dayMs), startOfDay(item.startMs))
  const endMs = addDays(lastDay, 1)
  return endMs === item.endMs ? null : { endMs }
}

export function describeResize(item: Item, changes: ItemChanges, t: Translate): string {
  const next = { ...item, ...changes }
  const minutes =
    next.type === 'task' && !next.isAllDay && isScheduled(next)
      ? ` · ${formatDuration(Math.round((next.endMs - next.startMs) / MINUTE_MS))}`
      : ''
  return t('toastResized', describeWhen(next, t) + minutes)
}
