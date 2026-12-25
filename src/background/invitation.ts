// Die Einladungskarte in der Mail (K5.1): Das Hintergrundskript findet die Einladung in der
// gezeigten Mail, liest sie mit Thunderbirds eigener Mechanik und führt aus, was die Karte wünscht.
import { inheritedHiddenIds, visibleItems } from '../core/calendar/choice'
import type { Calendar, CalendarItems } from '../core/calendar/types'
import type { FindRequest } from '../core/find-time/request'
import type { Translate } from '../core/format/format'
import { type CardInput, cardLabels, cardView } from '../core/invitation/card'
import {
  type Card,
  type CardReply,
  type CardRequest,
  parseCardRequest,
} from '../core/invitation/messages'
import type { Answer, AnswerResult, Invitation } from '../core/invitation/types'
import { senderName } from '../core/mail/excerpt'
import type { Settings } from '../core/settings/settings'
import { MINUTE_MS, startOfDay } from '../core/time/days'
import { addDays } from '../core/time/week'
import { winmailNote } from '../core/tnef/contents'
import { tnefIcs, tnefInvitation } from '../core/tnef/invitation'

export interface DisplayedMail {
  /** Thunderbirds Nummer der Mail in dieser Sitzung */
  id: number
  headerMessageId: string
  author: string
  subject: string
  recipients: string[]
  ccList: string[]
  date: Date
}

export interface MailFile {
  name: string
  contentType: string
  partName: string
  size: number
}

export interface InvitationApi {
  /** Die eine Mail, die der Tab zeigt */
  displayedMail(tabId: number): Promise<DisplayedMail | null>
  /** Die Textteile, die Thunderbird im Text der Mail führt; darunter der Kalenderteil */
  inlineParts(messageId: number): Promise<{ contentType: string; content: string }[]>
  attachments(messageId: number): Promise<MailFile[]>
  attachmentText(messageId: number, partName: string): Promise<string>
  attachmentBytes(messageId: number, partName: string): Promise<Uint8Array>
  readInvitation(messageId: number, ics: string): Promise<Invitation>
  answerInvitation(
    messageId: number,
    ics: string,
    answer: Answer,
    calendarId: string,
  ): Promise<AnswerResult>
  applyInvitation(messageId: number, ics: string): Promise<void>
  saveInvitation(messageId: number, ics: string, calendarId: string): Promise<void>
  listCalendars(): Promise<Calendar[]>
  getItems(startMs: number, endMs: number): Promise<CalendarItems[]>
  loadSettings(): Promise<Settings>
  requestFind(wish: Omit<FindRequest, 'at'>): Promise<void>
  t: Translate
}

interface CardScript {
  id: string
  js: string[]
  runAt: 'document_start' | 'document_end' | 'document_idle'
}

export interface ScriptsApi {
  registerScripts(scripts: CardScript[]): Promise<void>
  unregisterScripts(filter: { ids: string[] }): Promise<void>
}

const CARD_SCRIPT: CardScript = {
  id: 'linus-kalender-karte',
  js: ['card.js'],
  runAt: 'document_end',
}

/**
 * Lässt Thunderbird das Skript der Karte in jede gezeigte Mail laden: im Mail-Tab, im Tab einer
 * Mail und im eigenen Fenster (V145). Die Anmeldung überlebt das Schlafen des Hintergrundskripts;
 * darum löst jeder Start die alte ab.
 */
export async function registerCardScript(scripts: ScriptsApi): Promise<void> {
  await scripts.unregisterScripts({ ids: [CARD_SCRIPT.id] }).catch(() => {})
  await scripts.registerScripts([CARD_SCRIPT])
}

/** Grösser ist keine Einladung; so bleibt das Öffnen einer Mail mit grossem Anhang schnell */
const MAX_ICS_BYTES = 1_000_000
const isCalendarText = (text: string) => /^\s*BEGIN:VCALENDAR/i.test(text)
const isCalendarFile = ({ name, contentType, size }: MailFile) =>
  size <= MAX_ICS_BYTES &&
  (/^(text\/calendar|application\/ics)\b/i.test(contentType) || /\.ics$/i.test(name))

/** Ein `winmail.dat` mit Einladung ist klein; ein grösseres trägt Anhänge und wird nicht geladen */
const MAX_WINMAIL_BYTES = 5_000_000
const isWinmailFile = ({ name, contentType, size }: MailFile) =>
  size <= MAX_WINMAIL_BYTES &&
  (/^application\/(vnd\.)?ms-tnef\b/i.test(contentType) || /^winmail\.dat$/i.test(name))

export type MailSource =
  /** `winmail`: Die Kalenderdaten sind aus `winmail.dat` gelesen (V43) */
  | { kind: 'invitation'; ics: string; winmail: { isRecurring: boolean } | null }
  /** Ein `winmail.dat`, das sich nicht lesen liess (V150) */
  | { kind: 'unreadable' }
  /** Ein `winmail.dat` ohne Einladung; `files`: die Namen der Dateien darin (K8.10) */
  | { kind: 'plain'; files: string[] }

/**
 * Die Einladung der Mail: der Kalenderteil im Text, sonst ein Anhang mit Kalenderdaten, sonst
 * ein `winmail.dat`; `null`, wenn sie keine hat. Ein `winmail.dat` ohne Einladung meldet sich
 * als `plain`, wenn sich sonst keine Einladung findet.
 */
export async function findSource(
  api: InvitationApi,
  mail: DisplayedMail,
): Promise<MailSource | null> {
  const parts = await api.inlineParts(mail.id)
  const inline = parts.find(
    (part) => /^text\/calendar\b/i.test(part.contentType) && isCalendarText(part.content),
  )
  if (inline) return { kind: 'invitation', ics: inline.content, winmail: null }
  const files = await api.attachments(mail.id)
  for (const file of files.filter(isCalendarFile)) {
    const text = await api.attachmentText(mail.id, file.partName)
    // Ein Anhang ohne Methode ist ein Termin zum Weitergeben, keine Einladung (V146)
    if (isCalendarText(text) && /^METHOD:/im.test(text)) {
      return { kind: 'invitation', ics: text, winmail: null }
    }
  }
  let plain: MailSource | null = null
  for (const file of files.filter(isWinmailFile)) {
    const read = tnefInvitation(await api.attachmentBytes(mail.id, file.partName), {
      subject: mail.subject,
      sender: mail.author,
      recipients: [...mail.recipients, ...mail.ccList],
      dateMs: mail.date.getTime(),
    })
    if (read.kind === 'unreadable') return { kind: 'unreadable' }
    if (read.kind === 'invitation') {
      const { isRecurring } = read.invitation
      return { kind: 'invitation', ics: tnefIcs(read.invitation), winmail: { isRecurring } }
    }
    plain ??= { kind: 'plain', files: read.files }
  }
  return plain
}

async function buildCard(
  api: InvitationApi,
  mail: DisplayedMail,
  { ics, winmail }: Extract<MailSource, { kind: 'invitation' }>,
  isSent = false,
): Promise<Card> {
  const [invitation, calendars, settings] = await Promise.all([
    api.readInvitation(mail.id, ics),
    api.listCalendars(),
    api.loadSettings(),
  ])
  const { startMs } = invitation.item
  const dayMs = startMs === null ? null : startOfDay(startMs)
  const read = dayMs === null ? [] : await api.getItems(dayMs, addDays(dayMs, 1))
  // Vor dem ersten Öffnen des Kalender-Tabs gelten Thunderbirds eigene Haken
  const hiddenIds = settings.calendarsInherited
    ? settings.hiddenCalendarIds
    : inheritedHiddenIds(calendars, settings.hiddenCalendarIds)
  const input: CardInput = {
    invitation,
    author: mail.author,
    calendars,
    dayItems: visibleItems(
      read.flatMap((result) => result.items),
      hiddenIds,
    ),
    defaultCalendarId: settings.defaultCalendarId,
    isSent,
    winmail,
  }
  return { messageId: mail.id, view: cardView(input, api.t), labels: cardLabels(api.t) }
}

const NO_CARD: CardReply = { card: null, problem: '', notice: '' }
const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** Führt aus, was die Karte wünscht; `isSent`: Die Antwort ging hinaus */
async function carryOut(
  api: InvitationApi,
  request: Exclude<CardRequest, { type: 'card' }>,
  mail: DisplayedMail,
  ics: string,
): Promise<{ isSent: boolean; problem: string }> {
  switch (request.type) {
    case 'cardAnswer': {
      const { isSent, reason = '' } = await api.answerInvitation(
        mail.id,
        ics,
        request.answer,
        request.calendarId,
      )
      return { isSent, problem: isSent ? '' : api.t('cardSendFailed', reason) }
    }
    case 'cardSave':
      await api.saveInvitation(mail.id, ics, request.calendarId)
      break
    case 'cardApply':
      await api.applyInvitation(mail.id, ics)
      break
    case 'cardFindTime': {
      const { item, organizer } = await api.readInvitation(mail.id, ics)
      if (item.startMs === null) break
      const minutes = item.endMs === null ? 0 : Math.round((item.endMs - item.startMs) / MINUTE_MS)
      await api.requestFind({
        startMs: item.startMs,
        durationMinutes: item.isAllDay || minutes <= 0 ? null : minutes,
        reply: {
          messageId: mail.headerMessageId,
          sender: organizer?.name || senderName(mail.author),
          subject: mail.subject,
        },
      })
    }
  }
  return { isSent: false, problem: '' }
}

async function reply(
  api: InvitationApi,
  request: CardRequest,
  tabId: number | undefined,
): Promise<CardReply> {
  const mail = tabId === undefined ? null : await api.displayedMail(tabId)
  // Zeigt der Tab inzwischen eine andere Mail, gilt der Wunsch nicht mehr
  if (!mail || (request.type !== 'card' && request.messageId !== mail.id)) return NO_CARD
  const source = await findSource(api, mail)
  if (!source) return NO_CARD
  if (source.kind === 'unreadable' || source.kind === 'plain') {
    if (request.type !== 'card') return NO_CARD
    const notice =
      source.kind === 'plain' ? winmailNote(source.files, api.t) : api.t('cardWinmailUnreadable')
    return { ...NO_CARD, notice }
  }
  if (request.type === 'card') {
    // Kalenderdaten, die Thunderbird nicht als Einladung liest, bekommen keine Karte
    return buildCard(api, mail, source).then(
      (card) => ({ card, problem: '', notice: '' }),
      () => NO_CARD,
    )
  }
  const { isSent, problem } = await carryOut(api, request, mail, source.ics).catch(
    (error: unknown) => ({ isSent: false, problem: api.t('cardFailed', reasonOf(error)) }),
  )
  return { card: await buildCard(api, mail, source, isSent), problem, notice: '' }
}

/**
 * Antwortet auf einen Wunsch der Karte. Liefert `undefined` für alles, was kein solcher Wunsch
 * ist: Dann antwortet das Hintergrundskript auf die Nachricht nicht.
 */
export function answerCard(
  api: InvitationApi,
  value: unknown,
  tabId: number | undefined,
): Promise<CardReply> | undefined {
  const request = parseCardRequest(value)
  return request ? reply(api, request, tabId) : undefined
}
