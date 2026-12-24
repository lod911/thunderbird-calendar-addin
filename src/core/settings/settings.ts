/** Die Bereiche des Kalender-Tabs, in der Reihenfolge der Kopfzeile */
export const AREAS = ['plan', 'findTime', 'today'] as const
export type Area = (typeof AREAS)[number]

/** Die Ansichten im Bereich Planen */
export const VIEWS = ['dayColumns', 'week', 'month'] as const
export type View = (typeof VIEWS)[number]

export const MIN_MINI_MONTHS = 1
export const MAX_MINI_MONTHS = 4

export interface Settings {
  startArea: Area
  startView: View
  sidebarShown: boolean
  /** Wie viele Monate die Monatsleiste zeigt */
  miniMonths: number
  /** Kalender, deren Einträge der Kalender-Tab nicht zeigt */
  hiddenCalendarIds: string[]
  /** Wo neue Einträge landen; `null` heisst: im ersten beschreibbaren Kalender */
  defaultCalendarId: string | null
}

export const DEFAULT_SETTINGS: Settings = {
  startArea: 'plan',
  startView: 'week',
  sidebarShown: true,
  miniMonths: 2,
  hiddenCalendarIds: [],
  defaultCalendarId: null,
}

const oneOf = <T extends string>(allowed: readonly T[], value: unknown, fallback: T): T =>
  allowed.includes(value as T) ? (value as T) : fallback

const between = (min: number, max: number, value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value)
    ? Math.min(max, Math.max(min, Math.round(value)))
    : fallback

/** Prüft gespeicherte Werte; Unbekanntes fällt auf den Standard zurück. */
export function parseSettings(value: unknown): Settings {
  const stored =
    typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
  return {
    startArea: oneOf(AREAS, stored.startArea, DEFAULT_SETTINGS.startArea),
    startView: oneOf(VIEWS, stored.startView, DEFAULT_SETTINGS.startView),
    sidebarShown:
      typeof stored.sidebarShown === 'boolean'
        ? stored.sidebarShown
        : DEFAULT_SETTINGS.sidebarShown,
    miniMonths: between(
      MIN_MINI_MONTHS,
      MAX_MINI_MONTHS,
      stored.miniMonths,
      DEFAULT_SETTINGS.miniMonths,
    ),
    hiddenCalendarIds: Array.isArray(stored.hiddenCalendarIds)
      ? stored.hiddenCalendarIds.filter((id): id is string => typeof id === 'string')
      : [],
    defaultCalendarId:
      typeof stored.defaultCalendarId === 'string' ? stored.defaultCalendarId : null,
  }
}
