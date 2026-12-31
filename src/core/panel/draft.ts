// Der Entwurf im seitlichen Feld: ein neuer oder bestehender Eintrag, solange er bearbeitet wird.
// Jede Änderung im Feld ergibt einen neuen Entwurf; gespeichert wird erst mit «Speichern».
import { defaultCalendarId, writableCalendars } from '../calendar/choice'
import { type RepeatRule, ruleOfPreset, sameRule, tidyRule } from '../calendar/repeat-rule'
import type {
  Attendee,
  Calendar,
  Item,
  ItemChanges,
  ItemDraft,
  ItemType,
  MailLink,
} from '../calendar/types'
import type { Find } from '../detect/detect'
import { overlapping } from '../drag/drop-rule'
import { applyPick, type PickTarget } from '../pick/pick'
import type { Settings } from '../settings/settings'
import { type ShiftKey, shiftDay } from '../shift/shift'
import {
  addClock,
  atMinutes,
  clockLength,
  dayDiff,
  MINUTE_MS,
  minutesOfDay,
  startOfDay,
} from '../time/days'
import { addDays } from '../time/week'
import { isFormatted } from './description'

export interface Draft {
  /** Der Eintrag, der bearbeitet wird; `null`: ein neuer */
  item: Item | null
  type: ItemType
  title: string
  calendarId: string
  /** `null` nur bei einer Aufgabe ohne Datum */
  startMs: number | null
  /** Wie am Eintrag: bei Ganztägigem die Mitternacht nach dem letzten Tag */
  endMs: number | null
  isAllDay: boolean
  /** Dauer einer Aufgabe in Minuten */
  estimateMinutes: number
  /** Vorlauf der Erinnerung; `null`: keine */
  reminderMinutes: number | null
  location: string
  /** Adressen, wie sie im Feld stehen: mit Komma getrennt */
  attendees: string
  /** Die eigene Notiz */
  descriptionText: string
  descriptionHtml: string
  /** Mailverweis und Auszug; `excerpt: null`: Der User hat den Auszug entfernt */
  mail: MailLink | null
  /** Die Regel der Wiederholung aus dem Dialog «Wiederholung»; `null`: keine */
  repeatRule: RepeatRule | null
  /** Die Serie trägt eine Regel aus Thunderbird, die der Dialog nicht abbildet: Sie bleibt stehen */
  isRepeatKept: boolean
}

export interface DraftContext {
  settings: Pick<
    Settings,
    'newEventStart' | 'newTaskStart' | 'defaultCalendarId' | 'defaultReminder'
  >
  calendars: Calendar[]
  nowMs: number
}

export const EVENT_MINUTES = 60
export const TASK_MINUTES = 30
const MIN_ESTIMATE_MINUTES = 5
/** Beginn, wenn ein ganztägiger Eintrag eine Uhrzeit bekommt und der Standard «ganztägig» ist */
const FALLBACK_START_MINUTE = 8 * 60

const EMPTY_ITEM: Item = {
  id: '',
  calendarId: '',
  type: 'event',
  title: '',
  startMs: null,
  endMs: null,
  isAllDay: false,
  timezone: null,
  isCompleted: false,
  completedMs: null,
  percentComplete: 0,
  recurrenceId: null,
  isSeries: false,
  repeat: 'none',
  repeatUntilMs: null,
  repeatRule: null,
  location: '',
  descriptionText: '',
  descriptionHtml: '',
  mail: null,
  waiting: null,
  linkId: null,
  isProvisional: false,
  reminders: [],
  attendees: [],
  isInvitation: false,
  ownStatus: null,
  isFree: false,
  isCancelled: false,
  isOrganizer: false,
  lastModifiedMs: null,
  isReadOnly: false,
}

export type Times = Pick<Draft, 'startMs' | 'endMs' | 'isAllDay'>

const standardOf = (type: ItemType, { settings }: DraftContext) =>
  type === 'task' ? settings.newTaskStart : settings.newEventStart

/** Der Standard der Art an einem Tag: ganztägig oder ab der eingestellten Uhrzeit */
export function standardTimes(
  type: ItemType,
  dayMs: number,
  context: DraftContext,
  minutes: number,
): Times {
  const standard = standardOf(type, context)
  if (standard === 'allDay') return { isAllDay: true, startMs: dayMs, endMs: addDays(dayMs, 1) }
  const startMs = atMinutes(dayMs, standard)
  return { isAllDay: false, startMs, endMs: startMs + minutes * MINUTE_MS }
}

const nextDay = (context: DraftContext) => addDays(startOfDay(context.nowMs), 1)
const lengthOf = (draft: Pick<Draft, 'type' | 'estimateMinutes'>) =>
  draft.type === 'task' ? draft.estimateMinutes : EVENT_MINUTES

/**
 * Ein neuer Eintrag: nächster Tag, Standard der Art, Standardkalender, Standard-Vorlauf.
 * @param at Wo er im Kalender beginnen soll, etwa nach einem Doppelklick ins Raster
 */
export function newDraft(type: ItemType, context: DraftContext, at?: Partial<Times>): Draft {
  const estimateMinutes = TASK_MINUTES
  return {
    item: null,
    type,
    title: '',
    calendarId:
      defaultCalendarId(context.calendars, context.settings.defaultCalendarId, type) ?? '',
    ...standardTimes(type, nextDay(context), context, lengthOf({ type, estimateMinutes })),
    ...(at?.startMs != null ? { isAllDay: false, ...at } : {}),
    estimateMinutes,
    reminderMinutes: context.settings.defaultReminder,
    location: '',
    attendees: '',
    descriptionText: '',
    descriptionHtml: '',
    mail: null,
    repeatRule: null,
    isRepeatKept: false,
  }
}

/** Die Regel eines Eintrags; nennt er nur eine Vorgabe mit Namen, entsteht die Regel daraus */
const ruleOf = (item: Item): RepeatRule | null =>
  item.repeatRule ?? ruleOfPreset(item.repeat, item.repeatUntilMs)

const guestsOf = (item: Item) => item.attendees.filter((attendee) => !attendee.isOrganizer)

function estimateOf(item: Item): number {
  if (item.type !== 'task' || item.startMs === null || item.endMs === null || item.isAllDay) {
    return TASK_MINUTES
  }
  const minutes = Math.round((item.endMs - item.startMs) / MINUTE_MS)
  return minutes > 0 ? Math.max(MIN_ESTIMATE_MINUTES, minutes) : TASK_MINUTES
}

export function draftOf(item: Item): Draft {
  return {
    item,
    type: item.type,
    title: item.title,
    calendarId: item.calendarId,
    startMs: item.startMs,
    endMs: item.endMs,
    isAllDay: item.isAllDay,
    estimateMinutes: estimateOf(item),
    reminderMinutes: item.reminders[0]?.minutesBefore ?? null,
    location: item.location,
    attendees: guestsOf(item)
      .map((attendee) => attendee.email)
      .join(', '),
    descriptionText: item.descriptionText,
    descriptionHtml: item.descriptionHtml,
    mail: item.mail,
    repeatRule: ruleOf(item),
    isRepeatKept: item.repeat === 'custom' && item.repeatRule === null,
  }
}

/** Dieselben Angaben für einen anderen Termin; Datum, Zeit und Wiederholung bleiben die seinen */
export function appliedTo(draft: Draft, item: Item): Draft {
  const { startMs, endMs, isAllDay, repeatRule, isRepeatKept } = draftOf(item)
  return { ...draft, item, startMs, endMs, isAllDay, repeatRule, isRepeatKept }
}

/**
 * Das Duplikat (K9.5): derselbe Entwurf als neuer Eintrag, ohne jede Anpassung. Eine Regel aus
 * Thunderbird, die das Feld nicht abbildet, hängt am alten Eintrag und geht nicht mit.
 */
export const duplicated = (draft: Draft): Draft => ({ ...draft, item: null, isRepeatKept: false })

const TIME_KEYS = ['startMs', 'endMs', 'isAllDay'] as const

/**
 * Stellt den Entwurf auf einen neuen Stand des Eintrags: Was seit `was` nicht angefasst ist,
 * folgt ihm; was geändert ist, bleibt. Die Zeitangaben gehören zusammen: Ist eine davon
 * geändert, bleiben alle.
 */
function basedOn(fresh: Item, draft: Draft, was: Draft): Draft {
  const now = draftOf(fresh)
  const merged: Record<string, unknown> = { ...draft, item: fresh }
  // Einzeln gemischt läge das Ende des einen Stands vor dem Beginn des anderen
  const own: readonly (keyof Draft)[] = TIME_KEYS.some((key) => draft[key] !== was[key])
    ? [...TIME_KEYS, 'estimateMinutes']
    : []
  for (const key of Object.keys(now) as (keyof Draft)[]) {
    if (key !== 'item' && !own.includes(key) && draft[key] === was[key]) merged[key] = now[key]
  }
  return merged as unknown as Draft
}

/** Der Eintrag hat sich geändert, während das Feld offen ist (gezogen, abgehakt, Abgleich) */
export function rebased(draft: Draft, fresh: Item): Draft {
  if (!draft.item) return draft
  const merged = basedOn(fresh, draft, draftOf(draft.item))
  if (!describedAnew(fresh, draft.item)) return merged
  const { descriptionText, descriptionHtml } = fresh
  return { ...merged, descriptionText, descriptionHtml }
}

/**
 * Gespeichert ist der Stand `saving`; was der User seither eingegeben hat, wird zur Änderung am
 * gespeicherten Eintrag.
 */
export const continued = (draft: Draft, saving: Draft, saved: Item): Draft =>
  basedOn(saved, draft, saving)

type Described = Pick<Item, 'descriptionText' | 'descriptionHtml'>

const describedAnew = (now: Described, before: Described): boolean =>
  now.descriptionHtml !== before.descriptionHtml || now.descriptionText !== before.descriptionText

/**
 * Hat der User die Beschreibung im Feld geändert und zugleich jemand anderswo? Dann gewinnt die
 * neuere Fassung von anderswo, und das Feld sagt es.
 */
export const descriptionReplaced = (draft: Draft, fresh: Item): boolean =>
  draft.item !== null && describedAnew(draft, draft.item) && describedAnew(fresh, draft.item)

/** Der Entwurf als Eintrag, damit Raster und Overlay «Wann?» ihn zeigen können */
export const draftAsItem = (draft: Draft): Item => ({
  ...(draft.item ?? EMPTY_ITEM),
  type: draft.type,
  title: draft.title,
  calendarId: draft.calendarId,
  startMs: draft.startMs,
  endMs: draft.endMs,
  isAllDay: draft.isAllDay,
})

/** Bei einer Aufgabe mit Uhrzeit folgt das Ende aus Beginn und Dauer */
const withTaskEnd = (draft: Draft): Draft =>
  draft.type === 'task' && !draft.isAllDay && draft.startMs !== null
    ? { ...draft, endMs: draft.startMs + draft.estimateMinutes * MINUTE_MS }
    : draft

/** Das Ende zum neuen Beginn: beim Termin nach der Uhr, bei der Aufgabe nach ihrer Dauer */
const movedEnd = (type: ItemType, startMs: number, endMs: number, toMs: number): number =>
  type === 'task' ? toMs + (endMs - startMs) : addClock(toMs, clockLength(startMs, endMs))

/** Setzt den Tag; Uhrzeit und Dauer bleiben, Ganztägiges behält seine Länge */
export function withStartDay(draft: Draft, dayMs: number, context?: DraftContext): Draft {
  const day = startOfDay(dayMs)
  if (draft.startMs === null || draft.endMs === null) {
    return context
      ? withTaskEnd({ ...draft, ...standardTimes(draft.type, day, context, lengthOf(draft)) })
      : draft
  }
  if (draft.isAllDay) {
    const days = dayDiff(day, draft.startMs)
    return { ...draft, startMs: addDays(draft.startMs, days), endMs: addDays(draft.endMs, days) }
  }
  const startMs = atMinutes(day, minutesOfDay(draft.startMs))
  return { ...draft, startMs, endMs: movedEnd(draft.type, draft.startMs, draft.endMs, startMs) }
}

/** Der letzte Tag eines ganztägigen Eintrags; nie vor dem ersten */
export function withEndDay(draft: Draft, dayMs: number): Draft {
  if (draft.startMs === null) return draft
  const lastDay = Math.max(startOfDay(dayMs), startOfDay(draft.startMs))
  return { ...draft, endMs: addDays(lastDay, 1) }
}

export function withStartMinute(draft: Draft, minute: number): Draft {
  if (draft.startMs === null || draft.endMs === null) return draft
  const startMs = atMinutes(draft.startMs, minute)
  const endMs = movedEnd(draft.type, draft.startMs, draft.endMs, startMs)
  return withTaskEnd({ ...draft, startMs, endMs })
}

/** Das Ende am Tag des Beginns; liegt es nicht danach, ist der Folgetag gemeint */
export function withEndMinute(draft: Draft, minute: number): Draft {
  if (draft.startMs === null) return draft
  const sameDay = atMinutes(draft.startMs, minute)
  return { ...draft, endMs: sameDay > draft.startMs ? sameDay : addDays(sameDay, 1) }
}

export function withAllDay(draft: Draft, isAllDay: boolean, context: DraftContext): Draft {
  if (draft.startMs === null || draft.endMs === null || draft.isAllDay === isAllDay) return draft
  if (isAllDay) {
    const lastDay = startOfDay(Math.max(draft.startMs, draft.endMs - 1))
    return { ...draft, isAllDay, startMs: startOfDay(draft.startMs), endMs: addDays(lastDay, 1) }
  }
  const standard = standardOf(draft.type, context)
  const startMs = atMinutes(draft.startMs, standard === 'allDay' ? FALLBACK_START_MINUTE : standard)
  return { ...draft, isAllDay, startMs, endMs: startMs + lengthOf(draft) * MINUTE_MS }
}

/** Übernimmt Tag und Zeit eines Fundes aus dem Mailtext (V38, V138) */
export function withFind(
  draft: Draft,
  { dayMs, startMinute, endMinute }: Pick<Find, 'dayMs' | 'startMinute' | 'endMinute'>,
  context: DraftContext,
): Draft {
  // Ein Datum ohne Uhrzeit erhält die Standardzeit der Art
  if (startMinute === null) {
    return { ...draft, ...standardTimes(draft.type, dayMs, context, lengthOf(draft)) }
  }
  const hasEnd = endMinute !== null && endMinute > startMinute
  const minutes = hasEnd ? endMinute - startMinute : lengthOf(draft)
  const startMs = atMinutes(dayMs, startMinute)
  return {
    ...draft,
    isAllDay: false,
    startMs,
    endMs: startMs + minutes * MINUTE_MS,
    estimateMinutes: hasEnd ? minutes : draft.estimateMinutes,
  }
}

export const withEstimate = (draft: Draft, minutes: number): Draft =>
  withTaskEnd({ ...draft, estimateMinutes: minutes })

/** «Ohne Datum (ungeplant)» */
export const withoutDate = (draft: Draft): Draft => ({
  ...draft,
  startMs: null,
  endMs: null,
  isAllDay: false,
})

export const withDate = (draft: Draft, context: DraftContext): Draft =>
  draft.startMs === null ? withStartDay(draft, nextDay(context), context) : draft

/** «Verschieben auf»: Im Feld ändert sich nur der Tag */
export const shifted = (draft: Draft, key: ShiftKey, nowMs: number): Draft =>
  draft.startMs === null ? draft : withStartDay(draft, shiftDay(key, draft.startMs, nowMs))

/** Übernimmt, was im Overlay «Wann?» gewählt wurde */
export function withPick(draft: Draft, target: PickTarget, { settings }: DraftContext): Draft {
  const changes = applyPick(draftAsItem(draft), target, {
    eventStart: settings.newEventStart,
    taskStart: settings.newTaskStart,
  })
  if (!changes) return draft
  const { startMs = draft.startMs, endMs = draft.endMs, isAllDay = draft.isAllDay } = changes
  // Bei einer Aufgabe folgt das Ende aus der Dauer: Ein gezogener Zeitraum setzt darum auch sie
  const estimateMinutes =
    target.kind === 'span'
      ? Math.round((target.endMs - target.startMs) / MINUTE_MS)
      : draft.estimateMinutes
  return withTaskEnd({ ...draft, startMs, endMs, isAllDay, estimateMinutes })
}

/**
 * Aufgabe und Termin ineinander umwandeln (E11).
 * @param isStandard Ein neuer Entwurf, dessen Zeit der User noch nicht angefasst hat: Er bekommt
 *   den Standard der anderen Art
 */
export function withType(
  draft: Draft,
  type: ItemType,
  context: DraftContext,
  isStandard = false,
): Draft {
  if (draft.type === type) return draft
  if (!draft.item && isStandard) {
    const { calendarId, startMs, endMs, isAllDay } = newDraft(type, context)
    return { ...draft, type, calendarId, startMs, endMs, isAllDay }
  }
  const fits = writableCalendars(context.calendars, type).some(
    (candidate) => candidate.id === draft.calendarId,
  )
  const calendarId = fits
    ? draft.calendarId
    : (defaultCalendarId(context.calendars, context.settings.defaultCalendarId, type) ??
      draft.calendarId)
  if (type === 'task') {
    const minutes =
      draft.startMs !== null && draft.endMs !== null && !draft.isAllDay
        ? Math.max(MIN_ESTIMATE_MINUTES, Math.round((draft.endMs - draft.startMs) / MINUTE_MS))
        : draft.estimateMinutes
    return { ...draft, type, calendarId, estimateMinutes: minutes }
  }
  // Ein Termin braucht einen Tag: ohne Datum gilt der nächste Tag
  const times: Partial<Times> =
    draft.startMs === null ? standardTimes(type, nextDay(context), context, EVENT_MINUTES) : {}
  return { ...draft, type, calendarId, ...times }
}

/** Termine, mit denen sich der Entwurf überschneidet; nur bei einem Termin mit Uhrzeit */
export function draftOverlaps(draft: Draft, items: Item[]): Item[] {
  if (draft.type !== 'event' || draft.isAllDay) return []
  if (draft.startMs === null || draft.endMs === null) return []
  return overlapping(items, draftAsItem(draft), draft.startMs, draft.endMs)
}

/** Adressen aus dem Feld «Teilnehmer»: mit Komma oder Strichpunkt getrennt, ohne Doppelte */
export const parseAttendees = (text: string): string[] => [
  ...new Set(
    text
      .split(/[,;]/)
      .map((part) => part.trim().toLowerCase())
      .filter(Boolean),
  ),
]

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Was im Feld «Teilnehmer» steht und keine vollständige Adresse ist */
export const invalidAttendees = (text: string): string[] =>
  parseAttendees(text).filter((email) => !EMAIL.test(email))

/** Räumt vor dem Speichern auf: Titel ohne Rand, Ende nach dem Beginn, ein Termin hat einen Tag */
export function normalized(draft: Draft, context: DraftContext): Draft {
  return withTidyRepeat(withTidyTimes(draft, context))
}

/** Ohne Datum gibt es keine Wiederholung; «bis» liegt nie vor dem Beginn */
function withTidyRepeat(draft: Draft): Draft {
  if (draft.isRepeatKept || draft.repeatRule === null) return draft
  if (draft.startMs === null) return { ...draft, repeatRule: null }
  return { ...draft, repeatRule: tidyRule(draft.repeatRule, draft.startMs) }
}

function withTidyTimes(draft: Draft, context: DraftContext): Draft {
  const tidy = { ...draft, title: draft.title.trim() }
  if (tidy.startMs === null || tidy.endMs === null) {
    return tidy.type === 'task'
      ? withoutDate(tidy)
      : { ...tidy, ...standardTimes('event', nextDay(context), context, EVENT_MINUTES) }
  }
  if (tidy.isAllDay) {
    const startMs = startOfDay(tidy.startMs)
    return { ...tidy, startMs, endMs: Math.max(startOfDay(tidy.endMs), addDays(startMs, 1)) }
  }
  if (tidy.type === 'task') return withTaskEnd(tidy)
  return tidy.endMs > tidy.startMs
    ? tidy
    : { ...tidy, endMs: tidy.startMs + EVENT_MINUTES * MINUTE_MS }
}

const reminders = (minutes: number | null) => (minutes === null ? [] : [{ minutesBefore: minutes }])
const invited = (email: string): Attendee => ({ name: '', email, status: 'pending' })

/** Der neue Eintrag zum Anlegen; leere Angaben bleiben weg */
export function draftItem(draft: Draft): ItemDraft {
  const isEvent = draft.type === 'event'
  const emails = isEvent ? parseAttendees(draft.attendees) : []
  return {
    calendarId: draft.calendarId,
    type: draft.type,
    title: draft.title,
    startMs: draft.startMs,
    endMs: draft.endMs,
    isAllDay: draft.isAllDay,
    ...(isEvent && draft.location ? { location: draft.location } : {}),
    // Mit einer Mail reist die Notiz immer mit, auch die leere: Der Auszug steht in ihrem Text
    ...(isFormatted(draft.descriptionHtml)
      ? { descriptionHtml: draft.descriptionHtml }
      : draft.descriptionText || draft.mail
        ? { descriptionText: draft.descriptionText }
        : {}),
    ...(draft.mail ? { mail: draft.mail } : {}),
    ...(draft.reminderMinutes !== null && draft.startMs !== null
      ? { reminders: reminders(draft.reminderMinutes) }
      : {}),
    ...(emails.length > 0 ? { attendees: emails.map(invited) } : {}),
    ...(draft.repeatRule && draft.startMs !== null ? { repeatRule: draft.repeatRule } : {}),
  }
}

/** Ob «Speichern» die Regel der Serie ersetzt. Verglichen wird, was die Regeln sagen. */
export function isRepeatChanged(draft: Draft): boolean {
  const { item } = draft
  if (!item || draft.isRepeatKept) return false
  const tidy = (value: RepeatRule | null, startMs: number | null) =>
    value && startMs !== null ? tidyRule(value, startMs) : null
  return !sameRule(tidy(draft.repeatRule, draft.startMs), tidy(ruleOf(item), item.startMs))
}

/** Die Teilnehmer nach dem Bearbeiten: Bekannte behalten ihren Stand, neue gelten als eingeladen */
function attendeeChange(item: Item, text: string): Attendee[] | null {
  const wanted = parseAttendees(text)
  const known = guestsOf(item)
  const before = known.map((attendee) => attendee.email.toLowerCase())
  if (wanted.length === before.length && wanted.every((email) => before.includes(email))) {
    return null
  }
  return [
    ...item.attendees.filter((attendee) => attendee.isOrganizer),
    ...wanted.map(
      (email) => known.find((attendee) => attendee.email.toLowerCase() === email) ?? invited(email),
    ),
  ]
}

export interface DraftChanges {
  /** Nur was sich gegenüber dem Eintrag geändert hat */
  changes: ItemChanges
  /** Der Eintrag wechselt den Kalender */
  calendarId: string | null
  /** Der Eintrag wird Termin oder Aufgabe */
  type: ItemType | null
}

/** Hat das Feld Änderungen, die mit dem Schliessen verloren gingen (V153)? */
export function isUnsaved(draft: Draft): boolean {
  if (!draft.item) {
    // Ein neuer Entwurf: Zeit und Kalender sind Vorschläge, verloren ginge nur Eingetragenes
    return [draft.title, draft.location, draft.attendees, draft.descriptionText].some(
      (text) => text.trim() !== '',
    )
  }
  const { changes, calendarId, type } = draftChanges(draft)
  return Object.keys(changes).length > 0 || calendarId !== null || type !== null
}

/** Der Entwurf auf das zurückgeführt, was der User sieht: Leerräume und leerer Editor zählen nicht */
const entered = (draft: Draft) => ({
  ...draft,
  title: draft.title.trim(),
  location: draft.location.trim(),
  attendees: draft.attendees.trim(),
  descriptionText: draft.descriptionText.trim(),
  descriptionHtml: draft.descriptionText.trim() === '' ? '' : draft.descriptionHtml,
})

/** Hat der User seit dem Stand `earlier` etwas eingegeben? */
export const isChangedSince = (draft: Draft, earlier: Draft): boolean =>
  JSON.stringify(entered(draft)) !== JSON.stringify(entered(earlier))

/**
 * Hat der User den Entwurf angefangen (E39)? Bei einem neuen Eintrag zählt jede Abweichung vom
 * Entwurf `origin`, mit dem das Feld aufging: Was das Add-in vorausgefüllt hat, zählt nicht.
 */
export const isBegun = (draft: Draft, origin: Draft): boolean =>
  draft.item ? isUnsaved(draft) : isChangedSince(draft, origin)

/**
 * Ginge beim Wechsel zu «Zeit finden» etwas verloren? Tag und Dauer eines neuen Termins gehen
 * mit; ein bestehender verlöre seine geänderte Zeit.
 */
export function isBegunBesidesTime(draft: Draft, origin: Draft): boolean {
  if (draft.item) return isBegun(draft, origin)
  const { startMs, endMs, isAllDay } = origin
  return isBegun({ ...draft, startMs, endMs, isAllDay }, origin)
}

/** Was «Speichern» an einem bestehenden Eintrag ändert */
export function draftChanges(draft: Draft): DraftChanges {
  const { item } = draft
  if (!item) throw new Error('draftChanges braucht einen bestehenden Eintrag')
  const changes: ItemChanges = {}
  if (draft.title !== item.title) changes.title = draft.title
  if (draft.startMs !== item.startMs) changes.startMs = draft.startMs
  if (draft.endMs !== item.endMs) changes.endMs = draft.endMs
  if (draft.isAllDay !== item.isAllDay) changes.isAllDay = draft.isAllDay
  if (draft.type === 'event' && draft.location !== item.location) changes.location = draft.location
  if (describedAnew(draft, item) || draft.mail !== item.mail) {
    // Andere Apps zeigen nur den Text: HTML erst, wenn wirklich etwas formatiert ist
    if (isFormatted(draft.descriptionHtml)) changes.descriptionHtml = draft.descriptionHtml
    else changes.descriptionText = draft.descriptionText
    // Notiz und Mail reisen zusammen: Der Auszug steht auch im Text der Beschreibung
    if (draft.mail || item.mail) changes.mail = draft.mail
  }
  // Mehrere Erinnerungen aus Thunderbird bleiben stehen, solange der Vorlauf im Feld gleich bleibt
  if (draft.reminderMinutes !== (item.reminders[0]?.minutesBefore ?? null)) {
    changes.reminders = reminders(draft.reminderMinutes)
  }
  const attendees = draft.type === 'event' ? attendeeChange(item, draft.attendees) : null
  if (attendees) changes.attendees = attendees
  if (isRepeatChanged(draft)) {
    changes.repeatRule = draft.startMs === null ? null : draft.repeatRule
  }
  return {
    changes,
    calendarId: draft.calendarId === item.calendarId ? null : draft.calendarId,
    type: draft.type === item.type ? null : draft.type,
  }
}
