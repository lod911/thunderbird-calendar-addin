// Die Monatsleiste: Zellen eines Monats und die Farbstufe eines Tages.
import type { Item } from '../calendar/types'
import { startOfMonth } from '../time/days'
import { addDays, startOfWeek } from '../time/week'
import { itemsOnDay } from './day-list'

export interface MiniCell {
  dayMs: number
  /** Der Tag gehört zum Monat davor oder danach */
  isOther: boolean
}

/**
 * Die Zellen eines Monats, Montag zuerst. Mit `showNeighbours` füllen die Tage der Nachbarmonate
 * die erste und letzte Woche; ohne bleiben diese Zellen leer (`null`).
 */
export function miniMonthCells(monthMs: number, showNeighbours: boolean): (MiniCell | null)[] {
  const first = startOfMonth(monthMs)
  const month = new Date(first).getMonth()
  const monday = startOfWeek(first)
  const cells: (MiniCell | null)[] = []
  for (let index = 0; index < 42; index += 1) {
    const dayMs = addDays(monday, index)
    const isOther = new Date(dayMs).getMonth() !== month
    if (isOther && index >= 35) break
    cells.push(isOther && !showNeighbours ? null : { dayMs, isOther })
  }
  return cells
}

/** Termine eines Tages, mehrtägige an jedem ihrer Tage; Aufgaben zählen nicht */
export const eventCount = (items: Item[], dayMs: number): number =>
  itemsOnDay(items, dayMs).filter((item) => item.type === 'event').length

/** 0 = keine, 1 = wenige (1 bis 2), 2 = viele (ab 3) Termine */
export const densityLevel = (count: number): 0 | 1 | 2 => (count >= 3 ? 2 : count >= 1 ? 1 : 0)
