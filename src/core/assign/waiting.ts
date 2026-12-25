// «wartet auf …» am Eintrag (V172): so liegt der Zustand in Thunderbird (`X-LINUS-WAITING`).
import { ASSIGN_FORMS, type AssignForm, type Waiting } from '../calendar/types'

/** Prozentkodiert: Kommas, Strichpunkte und Zeilenwechsel zerlegten die Angabe sonst */
export const encodeWaiting = (waiting: Waiting | null): string =>
  waiting ? encodeURIComponent(JSON.stringify(waiting)) : ''

function isWaitingValue(value: unknown): value is Waiting {
  if (typeof value !== 'object' || value === null) return false
  const { to, sinceMs, form } = value as Record<string, unknown>
  return (
    Array.isArray(to) &&
    to.length > 0 &&
    to.every((entry) => typeof entry === 'string') &&
    typeof sinceMs === 'number' &&
    ASSIGN_FORMS.includes(form as AssignForm)
  )
}

/** Unlesbares heisst «wartet nicht» */
export function decodeWaiting(stored: string): Waiting | null {
  if (!stored) return null
  try {
    const value: unknown = JSON.parse(decodeURIComponent(stored))
    if (!isWaitingValue(value)) return null
    return { to: value.to, sinceMs: value.sinceMs, form: value.form }
  } catch {
    return null
  }
}
