// Vorgeschlagene Zeiten im Bereich «Zeit finden» (V44): Rahmen, Ziehen, ganzer Tag, Liste.

import { blocksDay, isBusy } from '../calendar/busy'
import type { Item } from '../calendar/types'
import { formatDateShort, formatTime, monthName, weekLabel } from '../format/format'
import { isScheduled } from '../layout/day-grid'
import {
  atMinutes,
  DAY_MS,
  MINUTE_MS,
  MINUTES_PER_DAY,
  minutesOfDay,
  startOfDay,
} from '../time/days'
import { addDays } from '../time/week'

export interface Slot {
  startMs: number
  endMs: number
  /**
   * Was der Vorschlag nennt: `start` nur Datum und Startzeit, `date` nur das Datum. Ohne Angabe
   * Datum und von–bis. Die Zeitspanne bleibt in jedem Fall erhalten (Raster, Überschneidungen).
   */
  shape?: 'start' | 'date'
  /** Der Vorschlag ist gebucht: die Kennung der Gruppe, zu der sein Termin gehört */
  linkId?: string
}

/** Der Tag gemäss Einstellung «Zeit finden: Tag von … bis …», in Minuten ab Mitternacht */
export interface DayWindow {
  fromMinute: number
  toMinute: number
}

export interface BusyBlock {
  startMinute: number
  endMinute: number
  /** Titel der Termine, die hier zusammenfallen */
  title: string
}

/** Ab so vielen Pixeln ist es ein Ziehen und kein Klick */
export const DRAG_START_PX = 4
/** Ziehen rastet immer auf eine Viertelstunde */
const DRAG_STEP = 15

/** Termine mit Uhrzeit, die den Tag berühren; Aufgaben und Ganztägiges belegen nichts */
function eventsOn(items: Item[], dayMs: number): BusyBlock[] {
  const day = startOfDay(dayMs)
  const blocks: BusyBlock[] = []
  for (const item of items) {
    if (!isBusy(item) || !isScheduled(item)) continue
    if (item.startMs >= day + DAY_MS || item.endMs <= day) continue
    blocks.push({
      startMinute: Math.max(0, Math.round((item.startMs - day) / MINUTE_MS)),
      endMinute: Math.min(MINUTES_PER_DAY, Math.round((item.endMs - day) / MINUTE_MS)),
      title: item.title,
    })
  }
  return blocks.sort((a, b) => a.startMinute - b.startMinute)
}

/** Die besetzte Zeit eines Tages; was sich überschneidet, ist ein Block mit allen Titeln */
export function busyBlocks(items: Item[], dayMs: number): BusyBlock[] {
  const merged: BusyBlock[] = []
  for (const block of eventsOn(items, dayMs)) {
    const last = merged.at(-1)
    if (last && block.startMinute < last.endMinute) {
      last.endMinute = Math.max(last.endMinute, block.endMinute)
      last.title += `, ${block.title}`
    } else merged.push({ ...block })
  }
  return merged
}

/**
 * Titel der Termine, die in der Zeit des Vorschlags liegen (E14). Mit `window` zählt bei einem
 * Vorschlag für den ganzen Tag auch Ganztägiges, zuerst genannt (K14.2).
 */
export function slotConflicts(items: Item[], slot: Slot, window?: DayWindow): string[] {
  const [from, to] = [minutesOfDay(slot.startMs), slotEndMinute(slot)]
  const isWholeDay = window !== undefined && from <= window.fromMinute && to >= window.toMinute
  const long = isWholeDay
    ? items.filter(
        (item) =>
          blocksDay(item) &&
          isScheduled(item) &&
          item.startMs < slot.endMs &&
          item.endMs > slot.startMs,
      )
    : []
  const timed = eventsOn(items, slot.startMs).filter(
    (block) => block.startMinute < to && block.endMinute > from,
  )
  return [...long, ...timed].map(({ title }) => title)
}

/** Das Ende in Minuten des Tages, an dem der Vorschlag beginnt */
const slotEndMinute = (slot: Slot): number =>
  Math.round((slot.endMs - startOfDay(slot.startMs)) / MINUTE_MS)

/** Halbe Stunden bei runder Dauer, sonst Viertelstunden, bei sehr kurzer Dauer 5 Minuten */
export const hoverStep = (durationMinutes: number): number =>
  durationMinutes % 30 === 0 ? 30 : durationMinutes < 15 ? 5 : 15

const between = (dayMs: number, fromMinute: number, toMinute: number): Slot => ({
  startMs: atMinutes(dayMs, fromMinute),
  endMs: atMinutes(dayMs, toMinute),
})

/** Der Rahmen unter der Maus: die gewählte Dauer, im Tag gemäss Einstellung (E13) */
export function hoverSlot(
  dayMs: number,
  pointerMinute: number,
  durationMinutes: number,
  window: DayWindow,
): Slot {
  const step = hoverStep(durationMinutes)
  const snapped = Math.floor(pointerMinute / step) * step
  const start = Math.max(window.fromMinute, Math.min(snapped, window.toMinute - durationMinutes))
  return between(dayMs, start, Math.min(start + durationMinutes, window.toMinute))
}

/** Die gezogene Zeitspanne zwischen Ansatz und Maus, mindestens eine Viertelstunde (E13) */
export function dragSlot(
  dayMs: number,
  anchorMinute: number,
  pointerMinute: number,
  window: DayWindow,
): Slot {
  const clamp = (minute: number) => Math.max(window.fromMinute, Math.min(minute, window.toMinute))
  const snap = (minute: number) => Math.floor(minute / DRAG_STEP) * DRAG_STEP
  const anchor = clamp(snap(anchorMinute))
  // Die Maus rastet auf die nächste Viertelstunde, nicht erst am Ende der laufenden
  const pointer = clamp(snap(pointerMinute + DRAG_STEP / 2))
  const from = Math.min(anchor, pointer)
  const to = Math.max(anchor, pointer, from + DRAG_STEP)
  return between(dayMs, from, Math.min(to, window.toMinute))
}

/** Ein Klick auf den Wochentag schlägt den ganzen Tag vor (E15) */
export const wholeDaySlot = (dayMs: number, window: DayWindow): Slot =>
  between(dayMs, window.fromMinute, window.toMinute)

/** Nimmt den Vorschlag auf; `null`, wenn dort schon einer steht */
export function addSlot(slots: Slot[], slot: Slot): Slot[] | null {
  if (slots.some((other) => other.startMs < slot.endMs && other.endMs > slot.startMs)) return null
  return [...slots, slot].sort((a, b) => a.startMs - b.startMs)
}

export const removeSlot = (slots: Slot[], startMs: number): Slot[] =>
  slots.filter((slot) => slot.startMs !== startMs)

/** Die Dauer der Liste, die der Dauer eines Termins am nächsten liegt (V153) */
export function nearestDuration(
  minutes: number | null,
  durations: readonly number[],
  fallback: number,
): number {
  if (!minutes || minutes <= 0) return fallback
  let best = fallback
  let distance = Number.POSITIVE_INFINITY
  for (const duration of durations) {
    // Bei gleichem Abstand gewinnt die längere: lieber etwas zu viel Zeit vorschlagen
    if (Math.abs(duration - minutes) <= distance) {
      best = duration
      distance = Math.abs(duration - minutes)
    }
  }
  return best
}

/** Der Vorschlag am Anfang einer freien Lücke, für die Bedienung ohne Maus (V153) */
export function gapSlot(
  dayMs: number,
  gap: { startMinute: number; endMinute: number },
  durationMinutes: number,
  nowMs: number,
): Slot | null {
  const [day, today] = [startOfDay(dayMs), startOfDay(nowMs)]
  if (day < today) return null
  const step = hoverStep(durationMinutes)
  // Heute beginnt der Vorschlag frühestens beim nächsten Schritt nach jetzt
  const earliest = day === today ? Math.ceil(minutesOfDay(nowMs) / step) * step : 0
  const start = Math.max(gap.startMinute, earliest)
  return start + durationMinutes > gap.endMinute
    ? null
    : between(day, start, start + durationMinutes)
}

/** Ein Vorschlag, der schon zu Ende ist: Er lässt sich nicht mehr wählen (V152) */
export const isPast = (slot: Slot, nowMs: number): boolean => slot.endMs <= nowMs

/** «18.–24. Januar · KW 3» */
export function findTitle(weekStartMs: number): string {
  const lastMs = addDays(weekStartMs, 6)
  const [first, last] = [new Date(weekStartMs), new Date(lastMs)]
  const days =
    first.getMonth() === last.getMonth()
      ? `${first.getDate()}.–${last.getDate()}. ${monthName(lastMs)}`
      : `${first.getDate()}. ${monthName(weekStartMs)} – ${last.getDate()}. ${monthName(lastMs)}`
  return `${days} · ${weekLabel(weekStartMs)}`
}

/** «10:00–11:00», nur mit Startzeit «10:00», nur mit Datum leer */
export function slotTime(slot: Slot): string {
  if (slot.shape === 'date') return ''
  const start = formatTime(slot.startMs)
  return slot.shape === 'start' ? start : `${start}–${formatTime(slot.endMs)}`
}

/** «Mo. 18. Januar, 10:00–11:00» */
export const slotLabel = (slot: Slot): string =>
  [formatDateShort(slot.startMs), slotTime(slot)].filter(Boolean).join(', ')
