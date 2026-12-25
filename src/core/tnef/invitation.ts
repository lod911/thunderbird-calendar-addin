// Macht aus einem gelesenen `winmail.dat` eine Einladung und schreibt sie als Kalendertext, damit
// sie denselben Weg geht wie jede andere (V146, V149). Reine Logik; wirft nichts nach aussen.
import { rtfToText, unpackRtf } from './rtf'
import {
  bytesOf,
  flagOf,
  type MapiProps,
  namedKey,
  numberOf,
  propKey,
  readTnef,
  textOf,
  timeOf,
} from './tnef'

/** Was die Mail selbst weiss; füllt Lücken der Datei */
export interface MailFacts {
  subject: string
  /** «Name <adresse>» oder nur die Adresse */
  sender: string
  recipients: string[]
  dateMs: number
}

export interface TnefPerson {
  name: string
  email: string
}

export interface TnefAttendee extends TnefPerson {
  isOptional: boolean
}

export interface TnefInvitation {
  method: 'REQUEST' | 'CANCEL' | 'REPLY'
  /** Nur bei einer Antwort */
  answer: 'ACCEPTED' | 'DECLINED' | 'TENTATIVE' | null
  uid: string
  sequence: number
  title: string
  startMs: number
  endMs: number
  isAllDay: boolean
  location: string
  text: string
  organizer: TnefPerson | null
  /** Bei einer Antwort: wer geantwortet hat */
  attendees: TnefAttendee[]
  /** Stand der Einladung; nie «jetzt», sonst sähe jedes Lesen wie eine Änderung aus */
  stampMs: number
  /** Die Regel der Wiederholung wird nicht gelesen (V149) */
  isRecurring: boolean
}

export type TnefResult =
  | { kind: 'invitation'; invitation: TnefInvitation }
  /** Ein `winmail.dat` ohne Einladung */
  | { kind: 'none' }
  | { kind: 'unreadable' }

const APPOINTMENT = '00062002-0000-0000-c000-000000000046'
const MEETING = '6ed8da90-450b-101b-98da-00aa003f1305'

const KEY = {
  subject: propKey(0x0037),
  subjectPrefix: propKey(0x003d),
  submitTime: propKey(0x0039),
  representingName: propKey(0x0042),
  representingEmail: propKey(0x0065),
  representingSmtp: propKey(0x5d02),
  senderName: propKey(0x0c1a),
  senderEmail: propKey(0x0c1f),
  senderSmtp: propKey(0x5d01),
  startDate: propKey(0x0060),
  endDate: propKey(0x0061),
  body: propKey(0x1000),
  rtf: propKey(0x1009),
  displayName: propKey(0x3001),
  emailAddress: propKey(0x3003),
  smtpAddress: propKey(0x39fe),
  recipientType: propKey(0x0c15),
  sequence: namedKey(APPOINTMENT, 0x8201),
  location: namedKey(APPOINTMENT, 0x8208),
  start: namedKey(APPOINTMENT, 0x820d),
  end: namedKey(APPOINTMENT, 0x820e),
  duration: namedKey(APPOINTMENT, 0x8213),
  allDay: namedKey(APPOINTMENT, 0x8215),
  recurrence: namedKey(APPOINTMENT, 0x8216),
  recurring: namedKey(APPOINTMENT, 0x8223),
  recurrenceType: namedKey(APPOINTMENT, 0x8231),
  globalId: namedKey(MEETING, 0x0003),
  cleanGlobalId: namedKey(MEETING, 0x0023),
  meetingRecurring: namedKey(MEETING, 0x0005),
} as const

type Kind = Pick<TnefInvitation, 'method' | 'answer'>

/** Die Art der Nachricht, in beiden Schreibweisen von Outlook */
const KINDS: Record<string, Kind> = {
  'ipm.microsoft schedule.mtgreq': { method: 'REQUEST', answer: null },
  'ipm.schedule.meeting.request': { method: 'REQUEST', answer: null },
  'ipm.microsoft schedule.mtgcncl': { method: 'CANCEL', answer: null },
  'ipm.schedule.meeting.canceled': { method: 'CANCEL', answer: null },
  'ipm.microsoft schedule.mtgrespp': { method: 'REPLY', answer: 'ACCEPTED' },
  'ipm.schedule.meeting.resp.pos': { method: 'REPLY', answer: 'ACCEPTED' },
  'ipm.microsoft schedule.mtgrespn': { method: 'REPLY', answer: 'DECLINED' },
  'ipm.schedule.meeting.resp.neg': { method: 'REPLY', answer: 'DECLINED' },
  'ipm.microsoft schedule.mtgrespa': { method: 'REPLY', answer: 'TENTATIVE' },
  'ipm.schedule.meeting.resp.tent': { method: 'REPLY', answer: 'TENTATIVE' },
}

const MINUTE_MS = 60_000
const LAST_MS = Date.UTC(2500, 0, 1)
const TEXT_LIMIT = 20_000
const RECIPIENT_CC = 2
const RECIPIENT_OTHER = 3

/** Ein Zeitpunkt, mit dem sich rechnen lässt; verfälschte Dateien liefern beliebige Zahlen */
const validTime = (ms: number | null): number | null =>
  ms !== null && Number.isFinite(ms) && ms > 0 && ms < LAST_MS ? ms : null

const isControl = (code: number): boolean => code < 0x20 || code === 0x7f

/** Eine Mailadresse, klein geschrieben; `null` für alles andere, z. B. Einträge des Verzeichnisses */
function address(text: string | null): string | null {
  const value = (text ?? '').trim().toLowerCase()
  if (value.length > 254 || !/^[^\s@<>"(),;:\\/]+@[^\s@<>"(),;:\\/]+$/.test(value)) return null
  for (const char of value) if (isControl(char.codePointAt(0) ?? 0)) return null
  return value
}

/** «Name <adresse>» aus dem Kopf der Mail */
function mailPerson(text: string): TnefPerson | null {
  const bracket = /^(.*)<([^<>]*)>\s*$/s.exec(text)
  const email = address(bracket ? (bracket[2] ?? '') : text)
  if (!email) return null
  const name = bracket ? (bracket[1] ?? '').replace(/^[\s"']+|[\s"']+$/g, '') : ''
  return { name, email }
}

/** Wer die Nachricht geschickt hat: aus der Datei, Lücken aus der Mail */
function fileSender(props: MapiProps, mail: MailFacts): TnefPerson | null {
  const fromMail = mailPerson(mail.sender)
  const name = textOf(props, KEY.representingName) ?? textOf(props, KEY.senderName)
  const email =
    address(textOf(props, KEY.representingSmtp)) ??
    address(textOf(props, KEY.representingEmail)) ??
    address(textOf(props, KEY.senderSmtp)) ??
    address(textOf(props, KEY.senderEmail)) ??
    fromMail?.email
  if (!email) return null
  return { name: (name ?? fromMail?.name ?? '').trim(), email }
}

function fileAttendees(recipients: MapiProps[]): TnefAttendee[] {
  const found: TnefAttendee[] = []
  for (const each of recipients) {
    const email = address(textOf(each, KEY.smtpAddress)) ?? address(textOf(each, KEY.emailAddress))
    const type = numberOf(each, KEY.recipientType)
    // Die dritte Art sind Räume und Geräte
    if (!email || type === RECIPIENT_OTHER) continue
    found.push({
      name: (textOf(each, KEY.displayName) ?? '').trim(),
      email,
      isOptional: type === RECIPIENT_CC,
    })
  }
  return found
}

function mailAttendees(mail: MailFacts): TnefAttendee[] {
  const found: TnefAttendee[] = []
  for (const each of mail.recipients) {
    const person = mailPerson(each)
    if (person) found.push({ ...person, isOptional: false })
  }
  return found
}

/** Ohne die Organisatorin und ohne doppelte Adressen */
function distinct(attendees: TnefAttendee[], organizer: TnefPerson | null): TnefAttendee[] {
  const seen = new Set(organizer ? [organizer.email] : [])
  return attendees.filter((each) => {
    if (seen.has(each.email)) return false
    seen.add(each.email)
    return true
  })
}

const GLOBAL_ID_HEAD = 40
const INSTANCE_FROM = 16
const INSTANCE_TO = 20
const VCAL_MARK = [0x76, 0x43, 0x61, 0x6c, 0x2d, 0x55, 0x69, 0x64, 0x01, 0x00, 0x00, 0x00]

/**
 * Die Kennung des Termins. Stammt er aus einem anderen Programm, steht dessen Kennung lesbar in
 * den Bytes. Sonst gelten alle Bytes als Hexzahl, der Tag des einzelnen Vorkommens auf null
 * gesetzt: So schreibt sie auch Outlook und ordnet die Antwort zu.
 */
function uidOf(bytes: Uint8Array | null): string | null {
  if (!bytes || bytes.length === 0) return null
  if (VCAL_MARK.every((byte, index) => bytes[GLOBAL_ID_HEAD + index] === byte)) {
    let uid = ''
    for (let index = GLOBAL_ID_HEAD + VCAL_MARK.length; index < bytes.length; index += 1) {
      const code = bytes[index] ?? 0
      if (code === 0) break
      if (code < 0x20 || code > 0x7e) return hexUid(bytes)
      uid += String.fromCharCode(code)
    }
    if (uid) return uid
  }
  return hexUid(bytes)
}

function hexUid(bytes: Uint8Array): string {
  let hex = ''
  for (let index = 0; index < bytes.length; index += 1) {
    const byte = index >= INSTANCE_FROM && index < INSTANCE_TO ? 0 : (bytes[index] ?? 0)
    hex += byte.toString(16).padStart(2, '0')
  }
  return hex.toUpperCase()
}

function textBody(props: MapiProps): string {
  let text = textOf(props, KEY.body)
  if (text === null) {
    const packed = bytesOf(props, KEY.rtf)
    const rtf = packed ? unpackRtf(packed) : null
    text = rtf === null ? '' : rtfToText(rtf)
  }
  return text.replace(/\r\n?/g, '\n').trim().slice(0, TEXT_LIMIT)
}

function titleOf(props: MapiProps, mail: MailFacts): string {
  const subject = textOf(props, KEY.subject)
  if (subject === null) return mail.subject.trim()
  // Outlook setzt «Abgesagt: » oder «Zugesagt: » davor und nennt den Vorsatz eigens
  const prefix = textOf(props, KEY.subjectPrefix) ?? ''
  return (prefix && subject.startsWith(prefix) ? subject.slice(prefix.length) : subject).trim()
}

function isRecurring(props: MapiProps): boolean {
  return (
    flagOf(props, KEY.recurring) === true ||
    flagOf(props, KEY.meetingRecurring) === true ||
    (numberOf(props, KEY.recurrenceType) ?? 0) > 0 ||
    (bytesOf(props, KEY.recurrence)?.length ?? 0) > 0
  )
}

/** Liest den Anhang `winmail.dat` einer Mail */
export function tnefInvitation(bytes: Uint8Array, mail: MailFacts): TnefResult {
  const file = readTnef(bytes)
  if (!file) return { kind: 'unreadable' }
  const kind = KINDS[file.messageClass.trim().toLowerCase()]
  if (!kind) {
    // Bricht die Datei vor der Art der Nachricht ab, kann es eine Einladung gewesen sein
    return file.isTruncated && !file.messageClass ? { kind: 'unreadable' } : { kind: 'none' }
  }
  const { props } = file
  const startMs = validTime(timeOf(props, KEY.start)) ?? validTime(timeOf(props, KEY.startDate))
  if (startMs === null) return { kind: 'unreadable' }
  const minutes = numberOf(props, KEY.duration)
  const endMs =
    validTime(timeOf(props, KEY.end)) ??
    validTime(timeOf(props, KEY.endDate)) ??
    validTime(minutes !== null && minutes >= 0 ? startMs + minutes * MINUTE_MS : null)
  if (endMs === null || endMs < startMs) return { kind: 'unreadable' }

  const sender = fileSender(props, mail)
  const isReply = kind.method === 'REPLY'
  // Die Antwort geht an die Organisatorin: Sie ist die Empfängerin der Mail
  const organizer = isReply ? (mailAttendees(mail)[0] ?? null) : sender
  const invited = fileAttendees(file.recipients)
  const attendees = isReply
    ? sender
      ? [{ ...sender, isOptional: false }]
      : []
    : distinct(invited.length > 0 ? invited : mailAttendees(mail), organizer)
  const stampMs = validTime(timeOf(props, KEY.submitTime)) ?? validTime(mail.dateMs) ?? 0
  const sequence = numberOf(props, KEY.sequence) ?? 0

  return {
    kind: 'invitation',
    invitation: {
      ...kind,
      uid:
        uidOf(bytesOf(props, KEY.globalId)) ??
        uidOf(bytesOf(props, KEY.cleanGlobalId)) ??
        `winmail-${startMs}-${stampMs}@linus-kalender`,
      sequence: Number.isInteger(sequence) && sequence > 0 ? sequence : 0,
      title: titleOf(props, mail),
      startMs,
      endMs,
      isAllDay: flagOf(props, KEY.allDay) === true,
      location: (textOf(props, KEY.location) ?? '').trim(),
      text: textBody(props),
      organizer: organizer ? { name: organizer.name, email: organizer.email } : null,
      attendees,
      stampMs,
      isRecurring: isRecurring(props),
    },
  }
}

// ── Die Einladung als Kalendertext ──────────────────────────────────────────────────────────

/** Text als Wert einer Zeile: Was in der Datei stand, kann nie eine eigene Zeile beginnen */
function escaped(text: string): string {
  let out = ''
  for (const char of text.replace(/\r\n?/g, '\n')) {
    if (char === '\n') out += '\\n'
    else if (char === '\\' || char === ';' || char === ',') out += `\\${char}`
    else if (isControl(char.codePointAt(0) ?? 0)) out += ' '
    else out += char
  }
  return out
}

/** Name als Zusatz in Anführungszeichen: ohne Anführungszeichen und Zeilenwechsel */
function quoted(name: string): string {
  let out = ''
  for (const char of name) {
    if (char === '"') continue
    out += isControl(char.codePointAt(0) ?? 0) ? ' ' : char
  }
  return out.replace(/\s+/g, ' ').trim()
}

function mailto(email: string): string {
  let out = ''
  for (const char of email) {
    if (!isControl(char.codePointAt(0) ?? 0) && char !== ' ') out += char
  }
  return `mailto:${out}`
}

const cn = (name: string): string => {
  const value = quoted(name)
  return value ? `;CN="${value}"` : ''
}

const LINE_BYTES = 73

const byteLength = (code: number): number =>
  code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x1_0000 ? 3 : 4

/** Bricht eine Zeile um; die Fortsetzung beginnt mit einem Leerzeichen, kein Zeichen wird zerteilt */
function folded(line: string): string[] {
  const lines: string[] = []
  let current = ''
  let used = 0
  for (const char of line) {
    const size = byteLength(char.codePointAt(0) ?? 0)
    if (used + size > LINE_BYTES) {
      lines.push(current)
      current = ' '
      used = 1
    }
    current += char
    used += size
  }
  lines.push(current)
  return lines
}

const two = (value: number): string => String(value).padStart(2, '0')

const utcStamp = (ms: number): string => {
  const date = new Date(ms)
  return (
    `${date.getUTCFullYear()}${two(date.getUTCMonth() + 1)}${two(date.getUTCDate())}` +
    `T${two(date.getUTCHours())}${two(date.getUTCMinutes())}${two(date.getUTCSeconds())}Z`
  )
}

const HALF_DAY_MS = 12 * 60 * MINUTE_MS

/**
 * Der Tag eines ganztägigen Termins. Outlook schreibt Mitternacht des Absenders; sitzt er in
 * einer anderen Zeitzone, liegt das hier ein paar Stunden daneben. Darum gilt die nächste
 * Mitternacht.
 */
const nearestDay = (ms: number): Date => {
  const date = new Date(ms + HALF_DAY_MS)
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

const dayStamp = (date: Date): string =>
  `${date.getFullYear()}${two(date.getMonth() + 1)}${two(date.getDate())}`

function times({ isAllDay, startMs, endMs }: TnefInvitation): string[] {
  if (!isAllDay) return [`DTSTART:${utcStamp(startMs)}`, `DTEND:${utcStamp(endMs)}`]
  const first = nearestDay(startMs)
  let after = nearestDay(endMs)
  if (after.getTime() <= first.getTime()) {
    after = new Date(first.getFullYear(), first.getMonth(), first.getDate() + 1)
  }
  return [`DTSTART;VALUE=DATE:${dayStamp(first)}`, `DTEND;VALUE=DATE:${dayStamp(after)}`]
}

/** Derselbe Text, so oft man fragt: Thunderbird vergleicht Stand und Folgenummer */
export function tnefIcs(invitation: TnefInvitation): string {
  const { method, answer, organizer } = invitation
  const lines = [
    'BEGIN:VCALENDAR',
    'PRODID:-//Linus-Kalender//winmail.dat//DE',
    'VERSION:2.0',
    `METHOD:${method}`,
    'BEGIN:VEVENT',
    `UID:${escaped(invitation.uid)}`,
    `SEQUENCE:${invitation.sequence}`,
    `DTSTAMP:${utcStamp(invitation.stampMs)}`,
    ...times(invitation),
    `SUMMARY:${escaped(invitation.title)}`,
  ]
  if (invitation.location) lines.push(`LOCATION:${escaped(invitation.location)}`)
  if (invitation.text) lines.push(`DESCRIPTION:${escaped(invitation.text)}`)
  if (method === 'CANCEL') lines.push('STATUS:CANCELLED')
  if (organizer) lines.push(`ORGANIZER${cn(organizer.name)}:${mailto(organizer.email)}`)
  for (const each of invitation.attendees) {
    const role = each.isOptional ? 'OPT-PARTICIPANT' : 'REQ-PARTICIPANT'
    const state = method === 'REPLY' ? (answer ?? 'NEEDS-ACTION') : 'NEEDS-ACTION'
    const wantsAnswer = method === 'REQUEST' ? 'TRUE' : 'FALSE'
    lines.push(
      `ATTENDEE${cn(each.name)};ROLE=${role};PARTSTAT=${state};RSVP=${wantsAnswer}:${mailto(each.email)}`,
    )
  }
  lines.push('END:VEVENT', 'END:VCALENDAR')
  return `${lines.flatMap(folded).join('\r\n')}\r\n`
}
