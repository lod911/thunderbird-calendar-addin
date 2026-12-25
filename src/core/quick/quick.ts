// Schnellaktionen zu einer Mail (V46, V162 bis V165): ein Eintrag mit einem Klick, ohne Feld.
import { defaultCalendarId, writableCalendars } from '../calendar/choice'
import type { Calendar, Item, ItemType } from '../calendar/types'
import { describeWhen, formatMinutes, type Translate } from '../format/format'
import {
  atLevel,
  type ExcerptLevels,
  excerptChoice,
  type MailSource,
  mailLinkOf,
} from '../mail/excerpt'
import {
  type Draft,
  type DraftContext,
  newDraft,
  withAllDay,
  withStartDay,
  withStartMinute,
} from '../panel/draft'
import type { Settings } from '../settings/settings'
import { dayDiff, minutesOfDay, startOfDay } from '../time/days'
import { addDays, startOfWeek } from '../time/week'

export const QUICK_RULES = [
  'next',
  'days2',
  'days3',
  'days4',
  'days5',
  'days6',
  'friday',
  'week',
] as const
export type QuickRule = (typeof QUICK_RULES)[number]

/** Die drei Zeilen, die immer dastehen */
const FIXED_RULES = ['next', 'friday', 'week'] as const satisfies readonly QuickRule[]

export interface QuickAction {
  type: ItemType
  rule: QuickRule
  /** Uhrzeit in Minuten; `null`: ganztägig */
  minute: number | null
  /** `null`: der Standardkalender der Art */
  calendarId: string | null
}

/** Was «Zuletzt verwendet» behält: immer mit dem Kalender, in dem gespeichert wurde */
export type RecentQuick = QuickAction & { calendarId: string }

const FRIDAY = 5
const DAY_MINUTES = 24 * 60
/** So viele bleiben im Speicher; gezeigt werden weniger, weil manche gerade nicht gelten */
const MAX_STORED = 8
const MAX_SHOWN = 4

const daysOf = (rule: QuickRule): number | null =>
  rule.startsWith('days') ? Number(rule.slice(4)) : null

/** Der Tag der Regel; gezählt wird ab heute */
export function quickDay(rule: QuickRule, nowMs: number): number {
  const today = startOfDay(nowMs)
  if (rule === 'week') return addDays(startOfWeek(today), 7)
  if (rule === 'friday') {
    // An einem Freitag ist es der Freitag der nächsten Woche
    const ahead = (FRIDAY - new Date(today).getDay() + 7) % 7 || 7
    return addDays(today, ahead)
  }
  return addDays(today, daysOf(rule) ?? 1)
}

/** Die Regel, die von heute aus auf diesen Tag führt; «Freitag» und «nächste Woche» gehen vor */
export function ruleOfDay(dayMs: number, nowMs: number): QuickRule | null {
  const day = startOfDay(dayMs)
  const ahead = dayDiff(day, startOfDay(nowMs))
  if (ahead === 1) return 'next'
  if (day === quickDay('friday', nowMs)) return 'friday'
  if (day === quickDay('week', nowMs)) return 'week'
  return QUICK_RULES.find((rule) => daysOf(rule) === ahead) ?? null
}

const standardMinute = (settings: Pick<Settings, 'newTaskStart'>): number | null =>
  settings.newTaskStart === 'allDay' ? null : settings.newTaskStart

/** Die drei festen Zeilen: eine Aufgabe zur Standardzeit im Standardkalender */
export const fixedActions = (settings: Pick<Settings, 'newTaskStart'>): QuickAction[] =>
  FIXED_RULES.map((rule) => ({
    type: 'task',
    rule,
    minute: standardMinute(settings),
    calendarId: null,
  }))

const RULE_KEYS: Partial<Record<QuickRule, string>> = {
  next: 'quickRuleNext',
  friday: 'quickRuleFriday',
  week: 'quickRuleWeek',
}

/** «Aufgabe: Freitag, 08:00»; ein anderer Kalender als der Standard steht dahinter */
export function quickLabel(action: QuickAction, calendars: Calendar[], t: Translate): string {
  const rule = t(RULE_KEYS[action.rule] ?? 'quickRuleDays', daysOf(action.rule) ?? '')
  const when = action.minute === null ? rule : `${rule}, ${formatMinutes(action.minute)}`
  const label = t(action.type === 'task' ? 'quickRowTask' : 'quickRowEvent', when)
  const calendar = calendars.find(({ id }) => id === action.calendarId)
  return calendar ? `${label} · ${calendar.name}` : label
}

/**
 * Der Eintrag zur Mail: Betreff als Titel, Tag aus der Regel, Mailverweis und Auszug. Der Mailtext
 * wird nicht nach einem Datum durchsucht; der Tag steht in der Zeile.
 */
export function quickDraft(
  mail: MailSource,
  action: QuickAction,
  context: DraftContext,
  t: Translate,
): Draft {
  const base = newDraft(action.type, context)
  const onDay = withStartDay(
    {
      ...base,
      title: mail.subject.trim() || t('mailNoSubject'),
      calendarId: action.calendarId ?? base.calendarId,
      mail: mailLinkOf(mail, t),
    },
    quickDay(action.rule, context.nowMs),
    context,
  )
  return action.minute === null
    ? withAllDay(onDay, true, context)
    : withStartMinute(withAllDay(onDay, false, context), action.minute)
}

/**
 * Was von der Mail gespeichert wird. Eine Schnellaktion fragt nie: Steht für den Kalender die
 * Antwort noch aus (V137), bleibt der Mailtext weg, und die Meldung sagt es.
 */
export function quickExcerpt(
  draft: Draft,
  calendar: Calendar | undefined,
  levels: ExcerptLevels,
): { draft: Draft; isWithoutText: boolean } {
  if (!draft.mail) return { draft, isWithoutText: false }
  const choice = excerptChoice(calendar, levels)
  const mail = atLevel(draft.mail, choice === 'ask' ? 'headers' : choice)
  return { draft: { ...draft, mail }, isWithoutText: choice === 'ask' }
}

export const quickMessage = (saved: Item, isWithoutText: boolean, t: Translate): string =>
  t(saved.type === 'task' ? 'quickCreatedTask' : 'quickCreatedEvent', describeWhen(saved, t)) +
  (isWithoutText ? t('quickWithoutText') : '')

// ── Zuletzt verwendet ───────────────────────────────────────────────────────────────────────

/** Was sich von einem Eintrag merken lässt, den der User aus einer Mail gespeichert hat */
export function recentOf(
  saved: Pick<Item, 'type' | 'startMs' | 'isAllDay' | 'calendarId'>,
  nowMs: number,
): RecentQuick | null {
  if (saved.startMs === null) return null
  const rule = ruleOfDay(saved.startMs, nowMs)
  if (!rule) return null
  return {
    type: saved.type,
    rule,
    minute: saved.isAllDay ? null : minutesOfDay(saved.startMs),
    calendarId: saved.calendarId,
  }
}

const isSame = (one: QuickAction, other: QuickAction) =>
  one.type === other.type &&
  one.rule === other.rule &&
  one.minute === other.minute &&
  one.calendarId === other.calendarId

/** Das Jüngste zuoberst, nichts doppelt */
export const withRecent = (list: RecentQuick[], entry: RecentQuick): RecentQuick[] =>
  [entry, ...list.filter((other) => !isSame(other, entry))].slice(0, MAX_STORED)

/**
 * Die Zeilen unter «Zuletzt verwendet»: höchstens vier, nur für Kalender, die es noch gibt und
 * die sich beschreiben lassen, und nichts, was einer festen Zeile gleicht.
 */
export function shownRecents(list: RecentQuick[], context: DraftContext): QuickAction[] {
  const fixed = fixedActions(context.settings)
  const standard = (type: ItemType) =>
    defaultCalendarId(context.calendars, context.settings.defaultCalendarId, type)
  return list
    .filter(({ type, calendarId }) =>
      writableCalendars(context.calendars, type).some(({ id }) => id === calendarId),
    )
    .map(
      (recent): QuickAction => ({
        ...recent,
        calendarId: recent.calendarId === standard(recent.type) ? null : recent.calendarId,
      }),
    )
    .filter((action) => !fixed.some((row) => isSame(row, action)))
    .slice(0, MAX_SHOWN)
}

function isRecent(value: unknown): value is RecentQuick {
  if (typeof value !== 'object' || value === null) return false
  const { type, rule, minute, calendarId } = value as Record<string, unknown>
  const isMinute =
    minute === null ||
    (typeof minute === 'number' && Number.isInteger(minute) && minute >= 0 && minute < DAY_MINUTES)
  return (
    (type === 'task' || type === 'event') &&
    QUICK_RULES.includes(rule as QuickRule) &&
    isMinute &&
    typeof calendarId === 'string'
  )
}

/** Liest die Liste aus dem Speicher; was nicht stimmt, fällt weg */
export const parseRecents = (value: unknown): RecentQuick[] =>
  Array.isArray(value)
    ? value
        .filter(isRecent)
        .map(({ type, rule, minute, calendarId }) => ({ type, rule, minute, calendarId }))
    : []
