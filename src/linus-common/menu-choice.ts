// Welche Zeile des Befehlsmenüs gewählt ist. Beim Tippen ist es die oberste, die sich ausführen
// lässt. Bei leerem Suchfeld gibt es keine Vorauswahl: Dort wählen nur die Pfeiltasten, vorher tut
// Enter nichts. Die Maus wählt nie: Die Zeile unter ihr hebt das Stylesheet des Add-ins hervor
// (`:hover`), ein Klick führt sie direkt aus. Gemerkt wird der Befehl und nicht seine Stelle:
// Kommen Zeilen anderer Add-ins nach, löst Enter weiter das aus, was eben hervorgehoben war.
import { useLayoutEffect, useState } from 'preact/hooks'

export interface MenuChoiceOptions<T> {
  /** Verschieden für jede Zeile der Liste */
  keyOf(entry: T): string
  isBlocked?(entry: T): boolean
  /** Was im Suchfeld steht; nur Leerzeichen zählen als leer */
  query: string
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
  /** Die gewählte Zeile; `NO_CHOICE`, solange keine gewählt ist */
  index: number
  pick(index: number): void
  /** Pfeiltasten: um `delta` Zeilen weiter, siehe `stepChoice` */
  step(delta: number, isRound?: boolean): void
  /** Bei jeder Eingabe im Suchfeld: Die Wahl beginnt von vorn, siehe `choiceIndex` */
  reset(): void
}

/** Keine Zeile ist gewählt */
export const NO_CHOICE = -1

/** So lange nach nachkommenden Zeilen gilt ein Klick nicht: Unter der Maus kann eine andere stehen */
const SETTLE_MS = 500

/**
 * Wo die gewählte Zeile steht. Ist der Befehl `picked` gewählt, gilt nur er: Fehlt er in der Liste,
 * rückt kein anderer nach. Sonst ist es mit Suchwort die oberste Zeile, die sich ausführen lässt.
 */
export function choiceIndex<T>(
  list: readonly T[],
  picked: string | null,
  { keyOf, isBlocked = () => false, query }: MenuChoiceOptions<T>,
): number {
  if (picked !== null) return list.findIndex((entry) => keyOf(entry) === picked)
  return query.trim() ? list.findIndex((entry) => !isBlocked(entry)) : NO_CHOICE
}

/**
 * Ob eine Taste der Eingabe gehört und nicht dem Menü: Solange ein Zeichen entsteht (Umlaut über
 * eine Tottaste, Eingabehilfe), schliesst Enter es ab, und die Pfeiltasten wählen es aus.
 */
export const isKeyForText = ({ key, isComposing }: KeyboardEvent): boolean =>
  isComposing && /^(Enter|Arrow|Page)/.test(key)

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

export function useMenuChoice<T>(list: readonly T[], options: MenuChoiceOptions<T>): MenuChoice {
  const { keyOf, isBlocked = () => false } = options
  const [picked, setPicked] = useState<string | null>(null)
  const [clicks] = useState(rowClicks)
  const index = choiceIndex(list, picked, options)
  const chosen = list[index]
  const key = chosen === undefined ? null : keyOf(chosen)
  // Auch die beim Tippen vorgewählte Zeile bleibt es, wenn danach andere über sie rücken
  useLayoutEffect(() => {
    if (key !== null) setPicked(key)
  }, [key, picked])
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
