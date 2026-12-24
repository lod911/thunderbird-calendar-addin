// Overlay «Wann?»: Ansichten, Titel, Hinweise und was ein Klick aus dem Eintrag macht.
import type { Item, ItemChanges } from '../calendar/types'
import { applyDrop, type DropDefaults, type DropTarget, dropDuration } from '../drag/drop-rule'
import {
  formatDateLong,
  formatDuration,
  formatMinutes,
  formatMonthTitle,
  formatWeekTitle,
  monthName,
} from '../format/format'
import { monthWeeks } from '../layout/bars'
import {
  addMonths,
  atMinutes,
  MINUTE_MS,
  MINUTES_PER_DAY,
  startOfDay,
  startOfMonth,
} from '../time/days'
import { addDays, startOfWeek } from '../time/week'

export const PICK_VIEWS = ['day', 'week', 'month', 'months'] as const
export type PickView = (typeof PICK_VIEWS)[number]

/** So viele Monate zeigt die Ansicht «3 Monate» */
export const PICK_MONTHS = 3
/** Das Raster, auf dem der Rahmen im Overlay der Maus folgt */
const PICK_SNAP_MINUTES = 30
/** Beginn mit «Standardzeit», wenn die Einstellung «ganztägig» lautet */
const FALLBACK_START_MINUTE = 8 * 60

/**
 * `move`: Ein Eintrag wurde gezogen und wird mit dem Klick gesetzt. `choose`: Das seitliche Feld
 * fragt nach Datum und Zeit. `end`: gefragt ist der letzte Tag eines ganztägigen Termins.
 */
export type PickMode = 'move' | 'choose' | 'end'

export type PickTarget =
  | Extract<DropTarget, { kind: 'time' | 'allday' | 'day' }>
  /** Der Tag mit dem Beginn aus den Einstellungen */
  | { kind: 'standard'; dayMs: number }

export function pickNavigate(view: PickView, dayMs: number, direction: number): number {
  if (view === 'day') return addDays(dayMs, direction)
  if (view === 'week') return addDays(dayMs, 7 * direction)
  return addMonths(dayMs, direction)
}

export function pickTitle(view: PickView, dayMs: number): string {
  if (view === 'day') return formatDateLong(dayMs)
  if (view === 'week') return formatWeekTitle(startOfWeek(dayMs))
  if (view === 'month') return formatMonthTitle(dayMs)
  const last = addMonths(dayMs, PICK_MONTHS - 1)
  return `${monthName(dayMs)} – ${formatMonthTitle(last)}`
}

export function pickRange(view: PickView, dayMs: number): { startMs: number; endMs: number } {
  if (view === 'day') return { startMs: startOfDay(dayMs), endMs: addDays(startOfDay(dayMs), 1) }
  if (view === 'week') {
    const monday = startOfWeek(dayMs)
    return { startMs: monday, endMs: addDays(monday, 7) }
  }
  if (view === 'month') {
    const weeks = monthWeeks(dayMs)
    return { startMs: weeks[0] ?? dayMs, endMs: addDays(weeks.at(-1) ?? dayMs, 7) }
  }
  return { startMs: startOfMonth(dayMs), endMs: addMonths(dayMs, PICK_MONTHS) }
}

/** «Aufgabe «Titel» · 30 Min» neben dem Titel des Overlays */
export function pickSubject(item: Item, field: 'start' | 'end'): string {
  const kind = item.type === 'task' ? 'Aufgabe' : 'Termin'
  const title = item.title ? ` «${item.title}»` : ''
  const duration = field === 'end' ? '' : ` · ${formatDuration(dropDuration(item))}`
  return `${kind}${title}${duration}`
}

interface HintInput {
  view: PickView
  mode: PickMode
  /** Der Eintrag kam über die Monatsleiste: Tag und Uhrzeit sind zwei Schritte */
  isStepped: boolean
  fromMinute: number
  toMinute: number
}

export function pickHint({ view, mode, isStepped, fromMinute, toMinute }: HintInput): string {
  if (mode === 'end') return 'Klick auf den letzten Tag des Termins.'
  const darker = view === 'months' ? ' Je dunkler, desto mehr Termine.' : ''
  if (view === 'month' || view === 'months') {
    return mode === 'move'
      ? `Schritt 1 von 2: Klick auf den Tag.${darker} Danach wählst du die Uhrzeit.`
      : `Klick auf einen Tag wählt das Datum.${darker} Für die Uhrzeit auf «Woche» oder «Tag» wechseln.`
  }
  const free = `Grün ist frei (${formatMinutes(fromMinute)} bis ${formatMinutes(toMinute)}).`
  if (mode === 'move' && view === 'day') {
    return `${isStepped ? 'Schritt 2 von 2: ' : ''}${free} Klick auf eine Uhrzeit setzt den Eintrag dorthin.`
  }
  return `${free} Klick auf eine Uhrzeit wählt Tag und Zeit, Klick auf den Tag oder in die Zeile «ganztägig» nur den Tag.`
}

/** Beginn des Rahmens unter dem Zeiger: die angefangene halbe Stunde */
export const pickMinute = (pointerMinute: number, durationMinutes: number): number =>
  Math.max(
    0,
    Math.min(
      MINUTES_PER_DAY - durationMinutes,
      Math.floor(pointerMinute / PICK_SNAP_MINUTES) * PICK_SNAP_MINUTES,
    ),
  )

/** Was die Wahl am Eintrag ändert; `null`: nichts */
export function applyPick(
  item: Item,
  target: PickTarget,
  defaults: DropDefaults,
): ItemChanges | null {
  if (target.kind !== 'standard') {
    const result = applyDrop(item, target, defaults)
    return result && 'changes' in result ? result.changes : null
  }
  const wanted = item.type === 'task' ? defaults.taskStart : defaults.eventStart
  const startMs = atMinutes(target.dayMs, wanted === 'allDay' ? FALLBACK_START_MINUTE : wanted)
  const endMs = startMs + dropDuration(item) * MINUTE_MS
  return item.startMs === startMs && item.endMs === endMs && !item.isAllDay
    ? null
    : { isAllDay: false, startMs, endMs }
}
