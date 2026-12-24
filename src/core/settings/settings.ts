/** Die Bereiche des Kalender-Tabs, in der Reihenfolge der Kopfzeile */
export const AREAS = ['plan', 'findTime', 'today'] as const
export type Area = (typeof AREAS)[number]

/** Die Ansichten im Bereich Planen */
export const VIEWS = ['dayColumns', 'week', 'month'] as const
export type View = (typeof VIEWS)[number]

export interface Settings {
  startArea: Area
  startView: View
}

export const DEFAULT_SETTINGS: Settings = { startArea: 'plan', startView: 'week' }

const oneOf = <T extends string>(allowed: readonly T[], value: unknown, fallback: T): T =>
  allowed.includes(value as T) ? (value as T) : fallback

/** Prüft gespeicherte Werte; Unbekanntes fällt auf den Standard zurück. */
export function parseSettings(value: unknown): Settings {
  const stored = typeof value === 'object' && value !== null ? (value as Partial<Settings>) : {}
  return {
    startArea: oneOf(AREAS, stored.startArea, DEFAULT_SETTINGS.startArea),
    startView: oneOf(VIEWS, stored.startView, DEFAULT_SETTINGS.startView),
  }
}
