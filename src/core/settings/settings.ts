import { TABLE_DATE_FORMATS, type TableDateFormat } from '../find-time/table'
import { EXCERPT_LEVELS, type ExcerptLevel, type ExcerptLevels } from '../mail/excerpt'
import { MAX_PANEL_WIDTH, MIN_PANEL_WIDTH, PANEL_WIDTH } from '../panel/width'

/** Die Bereiche des Kalender-Tabs, in der Reihenfolge der Kopfzeile */
export const AREAS = ['plan', 'findTime', 'today'] as const
export type Area = (typeof AREAS)[number]

/** Die Ansichten im Bereich Planen */
export const VIEWS = ['dayColumns', 'week', 'month'] as const
export type View = (typeof VIEWS)[number]

/**
 * Wohin Thunderbirds alter Aufgaben-Tab führt, solange Linus-Kalender ihn ersetzt: in den
 * Kalender-Tab, Bereich Planen mit der Aufgabenliste, oder in den Tab «Linus-Aufgaben»
 */
export const OLD_TASKS_TARGETS = ['plan', 'tasks'] as const
export type OldTasksTarget = (typeof OLD_TASKS_TARGETS)[number]

/**
 * Wo heute in Woche und Tagesspalten steht, beim Öffnen und nach «Heute»: in der Mitte der sieben
 * Tage, ganz links, oder in der Woche von Montag bis Sonntag
 */
export const TODAY_PLACES = ['center', 'left', 'monday'] as const
export type TodayPlace = (typeof TODAY_PLACES)[number]

export const MIN_MINI_MONTHS = 1
export const MAX_MINI_MONTHS = 4

/** Die Startansicht: eine feste, oder die zuletzt geöffnete */
export const START_VIEWS = [...VIEWS, 'last'] as const
export type StartView = (typeof START_VIEWS)[number]

/** Die Ansichten im Bereich «Zeit finden» */
export const FIND_TIME_VIEWS = ['day', 'week', 'month'] as const
export type FindTimeView = (typeof FIND_TIME_VIEWS)[number]

/** Wann ein neuer Vorschlag bei «Zeit finden» nur eine Startzeit trägt, ohne Ende */
export const FIND_TIME_START_ONLY = ['never', 'month', 'always'] as const
export type FindTimeStartOnly = (typeof FIND_TIME_START_ONLY)[number]

/** Wie die Vorschläge in die Mail und in die Zwischenablage kommen */
export const FIND_TIME_OUTPUTS = ['table', 'list'] as const
export type FindTimeOutput = (typeof FIND_TIME_OUTPUTS)[number]

/** So viele Sekunden bleibt eine Meldung mit «Rückgängig» stehen; zur Wahl */
export const TOAST_SECONDS: readonly number[] = [3, 5, 7, 10, 15, 30]

/** Deckkraft der eigenen Farbe für den heutigen Tag, in Prozent; zur Wahl */
export const TODAY_OPACITIES: readonly number[] = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100]
/** Ab dieser Deckkraft trägt die Farbe die Schrift selbst; darunter bleibt die Schrift des Schemas lesbar */
const INK_FROM_OPACITY = 60

/**
 * Welche Schrift auf der eigenen Farbe für heute lesbar ist: `dark` auf einer hellen, `light` auf
 * einer dunklen Farbe. `null`: Die Farbe tönt nur, die Schrift des Schemas bleibt.
 */
export function todayInk(color: string | null, opacity: number): 'dark' | 'light' | null {
  if (color === null || opacity < INK_FROM_OPACITY) return null
  const part = (at: number) => Number.parseInt(color.slice(at, at + 2), 16)
  // Wahrgenommene Helligkeit (Rec. 601), 0 bis 255
  return part(1) * 0.299 + part(3) * 0.587 + part(5) * 0.114 > 150 ? 'dark' : 'light'
}

export interface Settings {
  startArea: Area
  startView: StartView
  /** Die zuletzt geöffnete Ansicht im Bereich Planen */
  lastView: View
  /** Anzeigedauer einer Meldung, in Sekunden */
  toastSeconds: number
  /**
   * Eigene Farbe der bleibenden Meldung «… ist noch nicht gespeichert» (`#rrggbb`); `null`: wie
   * vorgegeben (`KEPT_COLOR`)
   */
  keptToastColor: string | null
  /** Eigene Farbe für den heutigen Tag (`#rrggbb`); `null`: wie vom Schema vorgegeben */
  todayColor: string | null
  /** Deckkraft dieser Farbe in Prozent */
  todayOpacity: number
  /** Erledigte Aufgaben erscheinen auch in den Ansichten */
  completedShown: boolean
  /** Aufgaben stehen in Woche, Tagesspalten und Monat; sonst nur in der Aufgabenliste */
  tasksInViews: boolean
  /** Planen, «Zeit finden» und Heute nennen das ganze Datum statt nur die Zahl des Tages */
  dayMonthName: boolean
  /** Die Monatsleiste links zeigt neben jeder Woche ihre Kalenderwoche */
  miniWeekNumbers: boolean
  /** Welche sieben Tage die Woche beim Öffnen und nach «Heute» zeigt */
  weekShows: TodayPlace
  /** Dasselbe für die Tagesspalten */
  dayColumnsShows: TodayPlace
  /** Die Aufgabenliste rechts im Bereich Planen ist aufgeklappt */
  taskListShown: boolean
  sidebarShown: boolean
  /** Wie viele Monate die Monatsleiste zeigt */
  miniMonths: number
  /** Breite des seitlichen Felds in Pixeln, im Kalender-Tab und im Tab der Aufgaben */
  panelWidth: number
  /** Kalender, deren Einträge der Kalender-Tab nicht zeigt */
  hiddenCalendarIds: string[]
  /** Thunderbirds eigene Haken sind einmal übernommen; seither gelten nur die eigenen */
  calendarsInherited: boolean
  /** Wo neue Einträge landen; `null` heisst: im ersten beschreibbaren Kalender */
  defaultCalendarId: string | null
  /** Beginn eines neuen Termins und eines Eintrags, der ohne Uhrzeit auf einen Tag gezogen wird */
  newEventStart: DefaultStart
  newTaskStart: DefaultStart
  /** Vorlauf der Erinnerung bei einem neuen Eintrag, in Minuten; `null`: keine */
  defaultReminder: number | null
  /**
   * Das Feld «Ort» fragt beim Tippen auch geo.admin.ch und Photon (K10.4). Ohne das kommen die
   * Vorschläge nur aus bisherigen Terminen und dem Adressbuch.
   */
  placesOnline: boolean
  /** Der Teil des Tages, in dem freie Zeit gesucht und grün gezeigt wird (Minuten) */
  findTimeFrom: number
  findTimeTo: number
  /** Dauer eines neuen Vorschlags im Bereich «Zeit finden», in Minuten */
  findTimeDuration: number
  /** So steht das Datum in der Tabelle für die Mail (V156) */
  findTimeDateFormat: TableDateFormat
  /** Mit dieser Ansicht beginnt der Bereich «Zeit finden» */
  findTimeView: FindTimeView
  findTimeStartOnly: FindTimeStartOnly
  findTimeOutput: FindTimeOutput
  /** Je Kalender auf einem Server: was von einer Mail am Eintrag steht. Ohne Angabe wird gefragt. */
  excerptLevels: ExcerptLevels
  /**
   * «Alles Alte wieder einblenden» (V182). Ohne das tritt Linus-Kalender an die Stelle von
   * Thunderbirds eigenem Kalender (die Übernahme); nur dann erscheint das Fenster der
   * Erinnerungen, sonst meldet Thunderbird selbst (V77).
   */
  showOld: boolean
  /** Wohin Thunderbirds alter Aufgaben-Tab führt, solange die Übernahme gilt */
  oldTasksTab: OldTasksTarget
  /** Der einmalige Hinweis «Linus-Kalender ersetzt jetzt Thunderbirds Kalender» ist gelesen */
  takeoverNoticed: boolean
}

/** Die Dauern zur Wahl für einen Vorschlag bei «Zeit finden» */
export const FIND_TIME_DURATIONS: readonly number[] = [5, 15, 30, 45, 60, 90, 120]

/** Minuten ab Mitternacht oder ganztägig */
export type DefaultStart = number | 'allDay'

const defaultStart = (value: unknown, fallback: DefaultStart): DefaultStart =>
  value === 'allDay' ||
  (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < 24 * 60)
    ? value
    : fallback

/** Die Vorläufe der Erinnerung zur Wahl: zur gesetzten Zeit, 5 Minuten … 1 Tag vorher */
export const REMINDER_MINUTES: readonly number[] = [0, 5, 15, 30, 60, 1440]

export const DEFAULT_SETTINGS: Settings = {
  startArea: 'plan',
  startView: 'week',
  lastView: 'week',
  toastSeconds: 5,
  keptToastColor: null,
  todayColor: null,
  todayOpacity: 40,
  completedShown: false,
  tasksInViews: true,
  dayMonthName: true,
  miniWeekNumbers: true,
  weekShows: 'center',
  dayColumnsShows: 'center',
  taskListShown: true,
  sidebarShown: true,
  miniMonths: 2,
  panelWidth: PANEL_WIDTH,
  hiddenCalendarIds: [],
  calendarsInherited: false,
  defaultCalendarId: null,
  newEventStart: 'allDay',
  newTaskStart: 8 * 60,
  defaultReminder: 30,
  placesOnline: false,
  findTimeFrom: 8 * 60,
  findTimeTo: 17 * 60,
  findTimeDuration: 60,
  findTimeDateFormat: 'shortMonth',
  findTimeView: 'week',
  findTimeStartOnly: 'month',
  findTimeOutput: 'table',
  excerptLevels: {},
  showOld: false,
  oldTasksTab: 'plan',
  takeoverNoticed: false,
}

function excerptLevels(value: unknown): ExcerptLevels {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {}
  return Object.fromEntries(
    Object.entries(value).filter(([, level]) => EXCERPT_LEVELS.includes(level as ExcerptLevel)),
  ) as ExcerptLevels
}

const oneOf = <T extends string>(allowed: readonly T[], value: unknown, fallback: T): T =>
  allowed.includes(value as T) ? (value as T) : fallback

const between = (min: number, max: number, value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value)
    ? Math.min(max, Math.max(min, Math.round(value)))
    : fallback

function findWindow(from: unknown, to: unknown): Pick<Settings, 'findTimeFrom' | 'findTimeTo'> {
  const isMinute = (value: unknown): value is number =>
    typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 24 * 60
  return isMinute(from) && isMinute(to) && from < to
    ? { findTimeFrom: from, findTimeTo: to }
    : { findTimeFrom: DEFAULT_SETTINGS.findTimeFrom, findTimeTo: DEFAULT_SETTINGS.findTimeTo }
}

const HEX_COLOR = /^#[0-9a-f]{6}$/i

/** Eine selbst gewählte Farbe, klein geschrieben; `null`: keine oder ungültig, also die Vorgabe */
const ownColor = (value: unknown): string | null =>
  typeof value === 'string' && HEX_COLOR.test(value) ? value.toLowerCase() : null

/** Die Ansicht, mit der der Bereich Planen beginnt */
export const firstView = ({ startView, lastView }: Settings): View =>
  startView === 'last' ? lastView : startView

/** Prüft gespeicherte Werte; Unbekanntes fällt auf den Standard zurück. */
export function parseSettings(value: unknown): Settings {
  const stored =
    typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
  return {
    startArea: oneOf(AREAS, stored.startArea, DEFAULT_SETTINGS.startArea),
    startView: oneOf(START_VIEWS, stored.startView, DEFAULT_SETTINGS.startView),
    lastView: oneOf(VIEWS, stored.lastView, DEFAULT_SETTINGS.lastView),
    toastSeconds: TOAST_SECONDS.includes(stored.toastSeconds as number)
      ? (stored.toastSeconds as number)
      : DEFAULT_SETTINGS.toastSeconds,
    keptToastColor: ownColor(stored.keptToastColor),
    todayColor: ownColor(stored.todayColor),
    todayOpacity: TODAY_OPACITIES.includes(stored.todayOpacity as number)
      ? (stored.todayOpacity as number)
      : DEFAULT_SETTINGS.todayOpacity,
    completedShown: stored.completedShown === true,
    // Nur ein ausdrückliches «nein» blendet aus
    tasksInViews: stored.tasksInViews !== false,
    dayMonthName: stored.dayMonthName !== false,
    miniWeekNumbers: stored.miniWeekNumbers !== false,
    weekShows: oneOf(TODAY_PLACES, stored.weekShows, DEFAULT_SETTINGS.weekShows),
    dayColumnsShows: oneOf(TODAY_PLACES, stored.dayColumnsShows, DEFAULT_SETTINGS.dayColumnsShows),
    taskListShown: stored.taskListShown !== false,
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
    panelWidth: between(MIN_PANEL_WIDTH, MAX_PANEL_WIDTH, stored.panelWidth, PANEL_WIDTH),
    hiddenCalendarIds: Array.isArray(stored.hiddenCalendarIds)
      ? stored.hiddenCalendarIds.filter((id): id is string => typeof id === 'string')
      : [],
    calendarsInherited: stored.calendarsInherited === true,
    defaultCalendarId:
      typeof stored.defaultCalendarId === 'string' ? stored.defaultCalendarId : null,
    newEventStart: defaultStart(stored.newEventStart, DEFAULT_SETTINGS.newEventStart),
    newTaskStart: defaultStart(stored.newTaskStart, DEFAULT_SETTINGS.newTaskStart),
    // Ein gewähltes «Keine» (null) bleibt; nur ein fehlender Wert wird zum Standard (V141)
    defaultReminder:
      stored.defaultReminder === null || REMINDER_MINUTES.includes(stored.defaultReminder as number)
        ? (stored.defaultReminder as number | null)
        : DEFAULT_SETTINGS.defaultReminder,
    placesOnline: stored.placesOnline === true,
    ...findWindow(stored.findTimeFrom, stored.findTimeTo),
    findTimeDuration: FIND_TIME_DURATIONS.includes(stored.findTimeDuration as number)
      ? (stored.findTimeDuration as number)
      : DEFAULT_SETTINGS.findTimeDuration,
    findTimeDateFormat: oneOf(
      TABLE_DATE_FORMATS,
      stored.findTimeDateFormat,
      DEFAULT_SETTINGS.findTimeDateFormat,
    ),
    findTimeView: oneOf(FIND_TIME_VIEWS, stored.findTimeView, DEFAULT_SETTINGS.findTimeView),
    findTimeStartOnly: oneOf(
      FIND_TIME_START_ONLY,
      stored.findTimeStartOnly,
      DEFAULT_SETTINGS.findTimeStartOnly,
    ),
    findTimeOutput: oneOf(
      FIND_TIME_OUTPUTS,
      stored.findTimeOutput,
      DEFAULT_SETTINGS.findTimeOutput,
    ),
    excerptLevels: excerptLevels(stored.excerptLevels),
    // Ein «takeover» aus Versionen vor 1.0 gilt nicht: Dafür gab es nie eine Zeile zur Wahl
    showOld: stored.showOld === true,
    oldTasksTab: oneOf(OLD_TASKS_TARGETS, stored.oldTasksTab, DEFAULT_SETTINGS.oldTasksTab),
    takeoverNoticed: stored.takeoverNoticed === true,
  }
}
