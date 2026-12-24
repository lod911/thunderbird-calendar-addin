// Raster eines Tages: Einträge mit Uhrzeit als Blöcke, Überlappendes nebeneinander.
import type { Item } from '../calendar/types'
import { DAY_MS, MINUTE_MS, MINUTES_PER_DAY } from '../time/days'
import { addDays } from '../time/week'

/** So viel Platz braucht ein Block mindestens, damit sein Titel lesbar bleibt */
export const MIN_BLOCK_MINUTES = 30

export interface TimedBlock {
  item: Item
  /** Minuten seit Mitternacht dieses Tages */
  startMinute: number
  endMinute: number
  column: number
  columnCount: number
  /** Der Eintrag beginnt am Vortag bzw. endet erst am Folgetag */
  continuesBefore: boolean
  continuesAfter: boolean
}

type Scheduled = Item & { startMs: number; endMs: number }

export const isScheduled = (item: Item): item is Scheduled =>
  item.startMs !== null && item.endMs !== null

/** Ganztägiges und Termine ab 24 Stunden stehen als Balken über den Tagen, nicht im Raster */
export const isBar = (item: Item): boolean =>
  isScheduled(item) && (item.isAllDay || item.endMs - item.startMs >= DAY_MS)

export function layoutDay(items: Item[], dayStartMs: number): TimedBlock[] {
  const dayEndMs = addDays(dayStartMs, 1)
  const blocks: TimedBlock[] = []
  for (const item of items) {
    if (!isScheduled(item) || isBar(item)) continue
    const { startMs, endMs } = item
    if (startMs >= dayEndMs || (endMs <= dayStartMs && startMs < dayStartMs)) continue
    const startMinute = Math.max(0, Math.round((startMs - dayStartMs) / MINUTE_MS))
    const endMinute = Math.min(MINUTES_PER_DAY, Math.round((endMs - dayStartMs) / MINUTE_MS))
    blocks.push({
      item,
      startMinute,
      endMinute: Math.min(MINUTES_PER_DAY, Math.max(endMinute, startMinute + MIN_BLOCK_MINUTES)),
      column: 0,
      columnCount: 1,
      continuesBefore: startMs < dayStartMs,
      continuesAfter: endMs > dayEndMs,
    })
  }
  blocks.sort((a, b) => a.startMinute - b.startMinute || b.endMinute - a.endMinute)

  // Was sich berührt, teilt sich die Breite; nach einer Lücke beginnt eine neue Gruppe
  let group: TimedBlock[] = []
  let groupEnd = 0
  const flush = () => {
    const columnEnds: number[] = []
    for (const block of group) {
      let column = 0
      while ((columnEnds[column] ?? 0) > block.startMinute) column += 1
      columnEnds[column] = block.endMinute
      block.column = column
    }
    for (const block of group) block.columnCount = columnEnds.length
    group = []
  }
  for (const block of blocks) {
    if (group.length > 0 && block.startMinute >= groupEnd) {
      flush()
      groupEnd = 0
    }
    group.push(block)
    groupEnd = Math.max(groupEnd, block.endMinute)
  }
  flush()
  return blocks
}
