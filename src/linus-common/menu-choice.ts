// Welche Zeile des Befehlsmenüs gewählt ist. Es gibt keine Vorauswahl (Q18): Gewählt wird nur mit
// den Pfeiltasten, vorher tut Enter nichts. Die Maus wählt nie: Die Zeile unter ihr hebt das
// Stylesheet des Add-ins hervor (`:hover`), ein Klick führt sie direkt aus. Gemerkt wird der Befehl
// und nicht seine Stelle: Kommen Zeilen anderer Add-ins nach, löst Enter weiter das aus, was der
// User gewählt hat.
import { useState } from 'preact/hooks'

export interface MenuChoiceOptions<T> {
  /** Verschieden für jede Zeile der Liste */
  keyOf(entry: T): string
  isBlocked?(entry: T): boolean
}

/** Was eine Zeile mit der Maus tut; ganz auf ihr Element zu legen */
export interface MenuRowEvents {
  onPointerDown(event: PointerEvent): void
  onClick(): void
}

/** Die Klicks auf die Zeilen eines Befehlsmenüs */
export interface RowClicks {
  /** Vor nachkommenden Zeilen: Ein Klick gilt einen Augenblick nicht */
  hold(): void
  /** Ein Klick führt die Zeile mit `run` aus */
  rowEvents(run: () => void): MenuRowEvents
}

export interface MenuChoice extends RowClicks {
  /** Die gewählte Zeile; `NO_CHOICE`, solange der User keine gewählt hat */
  index: number
  pick(index: number): void
  /** Pfeiltasten: um `delta` Zeilen weiter, siehe `stepChoice` */
  step(delta: number, isRound?: boolean): void
  /** Nach dem Tippen ist keine Zeile mehr gewählt */
  reset(): void
}

/** Keine Zeile ist gewählt */
export const NO_CHOICE = -1

/** So lange nach nachkommenden Zeilen gilt ein Klick nicht: Unter der Maus kann eine andere stehen */
const SETTLE_MS = 500

/**
 * Wohin eine Pfeiltaste führt. Ohne gewählte Zeile nach unten zur ersten und nach oben zur letzten,
 * die sich ausführen lässt (gibt es keine: zur ersten oder letzten überhaupt). Sonst um `delta`
 * Zeilen weiter, auch über gesperrte; am Rand bleibt die Wahl stehen oder läuft mit `isRound` rundum.
 */
export function stepChoice<T>(
  list: readonly T[],
  index: number,
  delta: number,
  isBlocked: (entry: T) => boolean,
  isRound = false,
): number {
  const { length } = list
  if (length === 0) return NO_CHOICE
  if (index < 0 || index >= length) {
    const isFree = (entry: T) => !isBlocked(entry)
    const free = delta > 0 ? list.findIndex(isFree) : list.findLastIndex(isFree)
    if (free >= 0) return free
    return delta > 0 ? 0 : length - 1
  }
  const next = index + delta
  return isRound ? ((next % length) + length) % length : Math.max(0, Math.min(length - 1, next))
}

/**
 * Die Maus an den Zeilen: Sie wählt nicht, ein Klick führt aus. Ausgenommen ist der Klick, dessen
 * Druck kurz nach `hold` kam: Dann kann eben eine andere Zeile unter die Maus gerückt sein.
 * `now` zählt wie `timeStamp` der Ereignisse.
 */
export function rowClicks(now: () => number = () => performance.now()): RowClicks {
  let changedAt = Number.NEGATIVE_INFINITY
  let isPressTooEarly = false
  return {
    hold() {
      changedAt = now()
    },
    rowEvents: (run) => ({
      onPointerDown({ timeStamp }) {
        isPressTooEarly = timeStamp - changedAt < SETTLE_MS
      },
      onClick() {
        if (!isPressTooEarly) run()
        isPressTooEarly = false
      },
    }),
  }
}

export function useMenuChoice<T>(
  list: readonly T[],
  { keyOf, isBlocked = () => false }: MenuChoiceOptions<T>,
): MenuChoice {
  const [picked, setPicked] = useState<string | null>(null)
  const [clicks] = useState(rowClicks)
  const index = picked === null ? NO_CHOICE : list.findIndex((entry) => keyOf(entry) === picked)
  const pick = (next: number) => {
    const entry = list[next]
    if (entry !== undefined) setPicked(keyOf(entry))
  }
  return {
    ...clicks,
    index,
    pick,
    step: (delta, isRound) => pick(stepChoice(list, index, delta, isBlocked, isRound)),
    reset: () => setPicked(null),
  }
}
