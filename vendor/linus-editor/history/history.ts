import type { Transaction } from '../editing/editing-area'
import { isSamePoint, type SelectionState } from '../editing/selection'

const MAX_STEPS = 500
const TYPING_PAUSE_MS = 1000
/** Eingaben, die zusammenhängend zu einem Schritt werden */
const GROUPED_SOURCES = new Set(['insertText', 'deleteContentBackward', 'deleteContentForward'])

interface Step extends Transaction {
  time: number
}

/** Verlauf für Rückgängig/Wiederholen. Zusammenhängendes Tippen ist ein Schritt. */
export class History {
  private done: Step[] = []
  private undone: Step[] = []
  private sealed = false

  constructor(private readonly now: () => number = Date.now) {}

  get canUndo(): boolean {
    return this.done.length > 0
  }

  get canRedo(): boolean {
    return this.undone.length > 0
  }

  record(transaction: Transaction): void {
    this.undone = []
    const time = this.now()
    const last = this.done.at(-1)
    if (last && !this.sealed && continues(last, transaction, time)) {
      this.done[this.done.length - 1] = {
        ...last,
        operations: [...last.operations, ...transaction.operations],
        selectionAfter: transaction.selectionAfter,
        time,
      }
      return
    }
    this.sealed = false
    this.done.push({ ...transaction, time })
    if (this.done.length > MAX_STEPS) this.done.shift()
  }

  /** Der nächste Eintrag beginnt in jedem Fall einen neuen Schritt. */
  seal(): void {
    this.sealed = true
  }

  takeUndo(): Transaction | null {
    const step = this.done.pop()
    if (!step) return null
    this.undone.push(step)
    this.sealed = true
    return step
  }

  takeRedo(): Transaction | null {
    const step = this.undone.pop()
    if (!step) return null
    this.done.push(step)
    this.sealed = true
    return step
  }

  clear(): void {
    this.done = []
    this.undone = []
  }
}

function continues(last: Step, next: Transaction, time: number): boolean {
  return (
    GROUPED_SOURCES.has(next.source) &&
    last.source === next.source &&
    time - last.time <= TYPING_PAUSE_MS &&
    isSameSelection(last.selectionAfter, next.selectionBefore)
  )
}

function isSameSelection(a: SelectionState | null, b: SelectionState | null): boolean {
  return !!a && !!b && isSamePoint(a.anchor, b.anchor) && isSamePoint(a.focus, b.focus)
}
