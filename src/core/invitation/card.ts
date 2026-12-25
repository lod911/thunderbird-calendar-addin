// Was die Einladungskarte in der Mail zeigt (K5.1): fertige Sätze und Masse. Das Skript in der
// Mail setzt daraus nur noch Elemente zusammen.
import { isBusy } from '../calendar/busy'
import { defaultCalendarId, writableCalendars } from '../calendar/choice'
import type { AttendeeStatus, Calendar, Item } from '../calendar/types'
import { describeWhen, formatDateShort, formatTime, type Translate } from '../format/format'
import { senderName } from '../mail/excerpt'
import { repeatLabel } from '../panel/options'
import { MINUTE_MS, startOfDay } from '../time/days'
import type { Answer, Invitation, Person } from './types'

/** Der Tagesstreifen reicht von 07:00 bis 20:00 */
export const STRIP_START_MIN = 7 * 60
export const STRIP_END_MIN = 20 * 60

export interface CardSpan {
  leftPct: number
  widthPct: number
}

export interface CardBlock extends CardSpan {
  title: string
  tip: string
  color: string
}

export interface CardChoice {
  id: string
  name: string
  color: string
  /** Auf welchem Weg die Antwort hinausgeht, wenn der Termin in diesem Kalender liegt */
  route: string
}

export interface CardForm {
  calendars: CardChoice[]
  calendarId: string
  /** Der Termin steht schon in einem Kalender und bleibt dort (V147) */
  isLocked: boolean
}

export type CardBody =
  /** Zusagen, Vorläufig, Absagen; `answered`: die schon gegebene Antwort, sonst leer */
  | { mode: 'answer'; form: CardForm; answered: string; note: string }
  /** Nicht eingeladen: nur eintragen */
  | { mode: 'save'; form: CardForm; hint: string }
  /** Absage oder Antwort eines Eingeladenen: im Kalender nachtragen */
  | { mode: 'apply'; text: string; action: string }
  | { mode: 'note'; text: string }

export interface CardView {
  title: string
  when: string
  place: string
  sender: string
  /** Woher die Einladung stammt, wenn nicht aus Kalenderdaten; `strong`: der Teil in Fett */
  source: { text: string; strong: string } | null
  notes: string[]
  day: { label: string; blocks: CardBlock[]; frame: CardSpan | null; isBad: boolean } | null
  verdict: { isBad: boolean; text: string; aside: string } | null
  body: CardBody
}

export interface CardInput {
  invitation: Invitation
  /** Absender der Mail, wie er im Kopf steht */
  author: string
  calendars: Calendar[]
  /** Die sichtbaren Einträge am Tag der Einladung */
  dayItems: Item[]
  defaultCalendarId: string | null
  /** Gleich nach dem Antworten: Die Antwort ging eben hinaus */
  isSent: boolean
  /** Die Einladung stammt aus `winmail.dat`; `isRecurring`: Sie wiederholt sich (V149) */
  winmail?: { isRecurring: boolean } | null
}

/** Die festen Beschriftungen der Karte */
export const cardLabels = (t: Translate) => ({
  enterIn: t('cardEnterIn'),
  calendar: t('cardCalendar'),
  accept: t('cardAccept'),
  tentative: t('cardTentative'),
  decline: t('cardDecline'),
  findTime: t('cardFindTime'),
  change: t('cardChange'),
  save: t('cardSave'),
  busy: t('cardBusy'),
})
export type CardLabels = ReturnType<typeof cardLabels>

const personName = (person: Person | null): string => person?.name || person?.email || ''

/** Lage auf dem Streifen in Prozent; `null`, wenn nichts davon zwischen 07:00 und 20:00 liegt */
function span(dayMs: number, startMs: number, endMs: number): CardSpan | null {
  const pct = (ms: number) => {
    const minutes = (ms - dayMs) / MINUTE_MS
    const clamped = Math.max(STRIP_START_MIN, Math.min(STRIP_END_MIN, minutes))
    return ((clamped - STRIP_START_MIN) / (STRIP_END_MIN - STRIP_START_MIN)) * 100
  }
  const round = (value: number) => Math.round(value * 100) / 100
  const leftPct = pct(startMs)
  const widthPct = pct(endMs) - leftPct
  return widthPct > 0 ? { leftPct: round(leftPct), widthPct: round(widthPct) } : null
}

type Timed = Item & { startMs: number; endMs: number }
const isTimedEvent = (item: Item): item is Timed =>
  item.type === 'event' && !item.isAllDay && item.startMs !== null && item.endMs !== null

function dayPart({ invitation, calendars, dayItems }: CardInput, t: Translate) {
  const { item } = invitation
  const { startMs, endMs } = item
  const isOffer = invitation.method === 'request' || invitation.method === 'publish'
  if (!isOffer || startMs === null || endMs === null) {
    return { day: null, verdict: null }
  }
  const others = dayItems.filter((other) => other.id !== item.id && other.type === 'event')
  const allDay = others.filter((other) => other.isAllDay).map((other) => other.title)
  const timed = others.filter(isTimedEvent)
  const dayMs = startOfDay(startMs)
  const colorOf = (calendarId: string) =>
    calendars.find((calendar) => calendar.id === calendarId)?.color ?? ''
  const range = (other: Timed) => `${formatTime(other.startMs)}–${formatTime(other.endMs)}`
  const named = (list: Timed[]) => list.map((other) => `${other.title} (${range(other)})`)
  // Eine ganztägige Einladung überschneidet sich mit nichts: Sie zählt nur auf (V148)
  const hits = item.isAllDay
    ? []
    : timed.filter((other) => isBusy(other) && other.startMs < endMs && other.endMs > startMs)
  const blocks = timed.flatMap((other): CardBlock[] => {
    const place = span(dayMs, other.startMs, other.endMs)
    if (!place) return []
    return [
      {
        title: other.title,
        tip: `${other.title} ${range(other)}`,
        color: colorOf(other.calendarId),
        ...place,
      },
    ]
  })
  const day = {
    label: t('cardYourDay', formatDateShort(dayMs)),
    blocks,
    frame: item.isAllDay ? { leftPct: 0, widthPct: 100 } : span(dayMs, startMs, endMs),
    isBad: hits.length > 0,
  }
  if (item.isAllDay) {
    const listed = [...named(timed), ...allDay]
    const text = listed.length > 0 ? t('cardDayItems', listed.join(', ')) : t('cardDayEmpty')
    return { day, verdict: { isBad: false, text, aside: '' } }
  }
  return {
    day,
    verdict: {
      isBad: hits.length > 0,
      text: hits.length > 0 ? t('cardOverlap', named(hits).join(', ')) : t('cardFree'),
      aside: allDay.length > 0 ? t('cardAllDayAside', allDay.join(', ')) : '',
    },
  }
}

const ANSWERED: Record<Answer, string> = {
  accepted: 'cardAccepted',
  tentative: 'cardTentativeDone',
  declined: 'cardDeclined',
}
const REPLIED: Record<AttendeeStatus, string> = {
  accepted: 'cardReplyAccepted',
  tentative: 'cardReplyTentative',
  declined: 'cardReplyDeclined',
  pending: 'cardReplyOther',
}

function requestBody(input: CardInput, organizer: string, t: Translate): CardBody {
  const { invitation, calendars } = input
  const { state, existing } = invitation
  const isPublished = invitation.method === 'publish'
  const nameOf = (calendarId: string) =>
    calendars.find((calendar) => calendar.id === calendarId)?.name ?? ''
  if (state === 'outdated') return { mode: 'note', text: t('cardOutdated') }

  const writable = writableCalendars(calendars)
  const offered = existing
    ? calendars.filter((calendar) => calendar.id === existing.calendarId)
    : writable
  const calendarId = existing?.calendarId ?? defaultCalendarId(calendars, input.defaultCalendarId)
  if (state === 'noCalendar' || !calendarId || offered.length === 0) {
    return { mode: 'note', text: t('cardNoCalendar') }
  }
  const form: CardForm = {
    calendars: offered.map(({ id, name, color }) => ({
      id,
      name,
      color,
      route: invitation.selfNotifying.includes(id)
        ? t('cardRouteServer', name, organizer)
        : t('cardRouteMail', organizer),
    })),
    calendarId,
    isLocked: existing !== null,
  }
  const own = existing?.ownStatus ?? null
  // Wer nicht antworten kann, hat den Termin höchstens eingetragen; ein zweites Mal gibt es nicht
  const canAnswer = invitation.isInvited && !isPublished
  const isStored =
    existing !== null && (!canAnswer || (state === 'answered' && (!own || own === 'pending')))
  if (isStored) return { mode: 'note', text: t('cardSaved', nameOf(calendarId)) }
  if (isPublished) return { mode: 'save', form, hint: t('cardPublished') }
  if (!invitation.isInvited) return { mode: 'save', form, hint: t('cardNotInvited') }
  if (state === 'answered' && own) {
    const parts = [t(ANSWERED[own as Answer])]
    if (own !== 'declined') parts.push(t('cardEnteredIn', nameOf(calendarId)))
    if (input.isSent) parts.push(t('cardReplySent', organizer))
    return { mode: 'answer', form, answered: parts.join(' · '), note: '' }
  }
  return {
    mode: 'answer',
    form,
    answered: '',
    note: state === 'update' ? t('cardUpdate', nameOf(calendarId)) : '',
  }
}

function body(input: CardInput, organizer: string, t: Translate): CardBody {
  const { method, state, replier } = input.invitation
  if (state === 'unsupported' || method === 'other') {
    return { mode: 'note', text: t('cardUnsupported') }
  }
  if (method === 'cancel') {
    return state === 'pending'
      ? { mode: 'apply', text: t('cardCancelled'), action: t('cardRemove') }
      : { mode: 'note', text: t('cardCancelDone') }
  }
  if (method === 'reply') {
    const text = t(REPLIED[replier?.status ?? 'pending'], personName(replier) || organizer)
    if (state === 'pending') return { mode: 'apply', text, action: t('cardNoteReply') }
    return {
      mode: 'note',
      text: `${text} ${t(state === 'missing' ? 'cardReplyMissing' : 'cardReplyDone')}`,
    }
  }
  return requestBody(input, organizer, t)
}

const WINMAIL = 'winmail.dat'

export function cardView(input: CardInput, t: Translate): CardView {
  const { item, organizer } = input.invitation
  const { winmail } = input
  const sender = personName(organizer) || senderName(input.author)
  return {
    title: item.title,
    when: describeWhen(item, t, { withYear: true }),
    place: item.location,
    sender,
    source: winmail ? { text: t('cardFromWinmail', WINMAIL), strong: WINMAIL } : null,
    notes: [
      ...(item.isSeries ? [t('cardRepeats', repeatLabel(item.repeat, t))] : []),
      ...(winmail?.isRecurring ? [t('cardWinmailRepeats')] : []),
    ],
    ...dayPart(input, t),
    body: body(input, sender, t),
  }
}
