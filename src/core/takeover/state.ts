// Ob Linus-Kalender Thunderbirds Kalender gerade ersetzt, und wenn nicht, woran es liegt.
import type { Translate } from '../format/format'

export interface TakeoverState {
  isTakenOver: boolean
  /** Stellen im Innern von Thunderbird, die die Selbstprüfung nicht fand; leer: nichts fehlt */
  missing: string[]
  /** So viele Stellen prüft die Selbstprüfung; 0: Sie lief nicht */
  total: number
}

export const NOT_TAKEN_OVER: TakeoverState = { isTakenOver: false, missing: [], total: 0 }

export function parseTakeoverState(value: unknown): TakeoverState {
  if (typeof value !== 'object' || value === null) return NOT_TAKEN_OVER
  const { isTakenOver, missing, total } = value as Record<string, unknown>
  return {
    isTakenOver: isTakenOver === true,
    missing: Array.isArray(missing) ? missing.filter((entry) => typeof entry === 'string') : [],
    total: typeof total === 'number' && Number.isInteger(total) && total > 0 ? total : 0,
  }
}

/** Die Übernahme war verlangt und kam nicht zustande: Der alte Kalender bleibt sichtbar */
export const hasFailed = (state: TakeoverState | null): state is TakeoverState =>
  state !== null && !state.isTakenOver && state.missing.length > 0

/** Der Satz für den Hinweis im Kalender-Tab (V81); `null`: nichts zu sagen */
export function takeoverProblem(state: TakeoverState | null, t: Translate): string | null {
  if (!hasFailed(state)) return null
  const count = state.missing.length
  if (state.total === 0) return t('takeoverFailed')
  return t(count === 1 ? 'takeoverFailedOne' : 'takeoverFailedMany', count, state.total)
}
