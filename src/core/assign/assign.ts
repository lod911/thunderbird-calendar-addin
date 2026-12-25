// Aufgabe zuweisen (V170 bis V172): Empfänger, Betreff und Text der Mail, die Aufgabe als Datei
// im Kalenderformat, und der Zustand «wartet auf …». Reine Logik.
import type { AssignForm, Item, ItemChanges, Repeat, Waiting } from '../calendar/types'
import { describeWhen, formatDateShort, type Translate } from '../format/format'
import { dayStamp, escaped, icsText, utcStamp } from '../ics/lines'
import { senderName } from '../mail/excerpt'
import { addDays } from '../time/week'
import { taskRequestTnef } from '../tnef/task-request'

export { decodeWaiting, encodeWaiting } from './waiting'

/** Was der Dialog «Aufgabe zuweisen» ergibt */
export interface AssignRequest {
  /** Die Empfänger, wie eingegeben: «Name <adresse>» oder nur die Adresse */
  to: string[]
  form: AssignForm
}

export interface Recipients {
  /** Gültige Empfänger, wie eingegeben; jede Adresse einmal */
  list: string[]
  /** Was keine Adresse ist */
  invalid: string[]
}

const ADDRESS = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/
const NAMED = /^([^<>]*)<([^<>]*)>$/

/** Die Adresse eines Empfängers, klein geschrieben; `null`, wenn es keine ist */
function addressOf(recipient: string): string | null {
  const named = NAMED.exec(recipient)
  const address = (named ? (named[2] ?? '') : recipient).trim()
  return ADDRESS.test(address) ? address.toLowerCase() : null
}

/** Trennt an Kommas und Strichpunkten, nicht aber innerhalb von Anführungszeichen */
function parts(text: string): string[] {
  const list: string[] = []
  let current = ''
  let isQuoted = false
  for (const char of text) {
    if (char === '"') isQuoted = !isQuoted
    if (!isQuoted && (char === ',' || char === ';')) {
      list.push(current)
      current = ''
    } else {
      current += char
    }
  }
  list.push(current)
  return list.map((part) => part.trim()).filter(Boolean)
}

export function parseRecipients(text: string): Recipients {
  const list: string[] = []
  const invalid: string[] = []
  const seen = new Set<string>()
  for (const part of parts(text)) {
    const address = addressOf(part)
    if (!address) invalid.push(part)
    else if (!seen.has(address)) {
      seen.add(address)
      list.push(part)
    }
  }
  return { list, invalid }
}

export const assignSubject = (item: Item, t: Translate): string => t('assignSubject', item.title)

const REPEAT_LABELS: Partial<Record<Repeat, string>> = {
  daily: 'repeatDaily',
  weekly: 'repeatWeekly',
  biweekly: 'repeatBiweekly',
  monthly: 'repeatMonthly',
  yearly: 'repeatYearly',
  custom: 'repeatCustom',
}

/** Der lesbare Text der Mail: Titel, Fällig, eigene Notiz; nie der Auszug einer Mail */
export function assignText(item: Item, t: Translate): string {
  const head = [t('assignTextTitle', item.title)]
  if (item.startMs !== null) {
    head.push(t('assignTextDue', describeWhen(item, t, { withYear: true })))
  }
  const repeat = REPEAT_LABELS[item.repeat]
  if (repeat) head.push(t('assignTextRepeat', t(repeat)))
  const note = item.descriptionText.trim()
  return `${[head.join('\n'), note].filter(Boolean).join('\n\n')}\n`
}

const RULES: Partial<Record<Repeat, string>> = {
  daily: 'FREQ=DAILY',
  weekly: 'FREQ=WEEKLY',
  biweekly: 'FREQ=WEEKLY;INTERVAL=2',
  monthly: 'FREQ=MONTHLY',
  yearly: 'FREQ=YEARLY',
}

/** Beginn und Fällig; ohne Dauer nur «Fällig» */
function times({ startMs, endMs, isAllDay }: Item): string[] {
  if (startMs === null || endMs === null) return []
  if (isAllDay) {
    const lastDay = Math.max(startMs, addDays(endMs, -1))
    const due = `DUE;VALUE=DATE:${dayStamp(new Date(lastDay))}`
    return lastDay > startMs ? [`DTSTART;VALUE=DATE:${dayStamp(new Date(startMs))}`, due] : [due]
  }
  const due = `DUE:${utcStamp(endMs)}`
  return endMs > startMs ? [`DTSTART:${utcStamp(startMs)}`, due] : [due]
}

function rule({ repeat, repeatUntilMs, isAllDay, startMs }: Item): string[] {
  const frequency = RULES[repeat]
  if (!frequency || startMs === null) return []
  if (repeatUntilMs === null) return [`RRULE:${frequency}`]
  // Das Ende hat dieselbe Art wie der Beginn: ein Datum, oder der Schluss des letzten Tages
  const until = isAllDay
    ? dayStamp(new Date(repeatUntilMs))
    : utcStamp(addDays(repeatUntilMs, 1) - 1000)
  return [`RRULE:${frequency};UNTIL=${until}`]
}

/**
 * Die Aufgabe im Kalenderformat, ohne Methode (V171). Nicht darin: Auszug und Verweis einer Mail,
 * Erinnerung, Ort, Eingeladene und die eigenen `X-LINUS-…`-Angaben.
 */
export function assignIcs(item: Item, nowMs: number): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'PRODID:-//Linus-Kalender//Aufgabe//DE',
    'VERSION:2.0',
    'BEGIN:VTODO',
    `UID:${escaped(item.id)}`,
    `DTSTAMP:${utcStamp(nowMs)}`,
    `SUMMARY:${escaped(item.title)}`,
    ...times(item),
    ...rule(item),
  ]
  const note = item.descriptionText.trim()
  if (note) lines.push(`DESCRIPTION:${escaped(note)}`)
  lines.push('END:VTODO', 'END:VCALENDAR')
  return icsText(lines)
}

/** Die Datei, die an der Mail hängt */
export interface AssignAttachment {
  name: string
  type: string
  content: string | Uint8Array
}

/** Je nach Form die Aufgabe im Kalenderformat oder die Aufgabenanfrage für Outlook (V171) */
export function assignAttachment(
  item: Item,
  { to, form }: AssignRequest,
  nowMs: number,
  t: Translate,
): AssignAttachment {
  if (form === 'outlook') {
    return { name: 'winmail.dat', type: 'application/ms-tnef', content: taskRequestTnef(item, to) }
  }
  return { name: t('assignFileName'), type: 'text/calendar', content: assignIcs(item, nowMs) }
}

/**
 * Der Satz, wenn die Wiederholung nicht mitgeht: In der Datei fehlt nur eine eigene Regel, in der
 * Aufgabenanfrage fehlt jede. `null`: Es geht nichts verloren.
 */
export function lostRepeat(item: Item, form: AssignForm, t: Translate): string | null {
  if (form === 'outlook') return item.repeat === 'none' ? null : t('assignRepeatLostOutlook')
  return item.repeat === 'custom' ? t('assignRepeatLost') : null
}

// ── «wartet auf …» ──────────────────────────────────────────────────────────────────────────

/** Nur eine offene Aufgabe wartet; Abhaken beendet den Zustand mit */
export const isWaiting = (item: Item): item is Item & { waiting: Waiting } =>
  item.type === 'task' && !item.isCompleted && item.waiting !== null

/**
 * Abhaken beendet «wartet auf …» mit. Bei einem Vorkommen einer Serie bleibt es stehen: Die
 * weiteren Vorkommen sind weiterhin zugewiesen, und das abgehakte zeigt es ohnehin nicht mehr.
 */
export function endsWaiting(item: Item, changes: ItemChanges): ItemChanges {
  const isEnding = changes.isCompleted === true && item.waiting !== null
  return isEnding && item.recurrenceId === null ? { ...changes, waiting: null } : changes
}

/** Die Empfänger mit Namen, sonst mit Adresse */
export const waitingNames = (waiting: Waiting): string => waiting.to.map(senderName).join(', ')

/** «wartet auf Name», für Listen und Ansichten */
export const waitingShort = (waiting: Waiting, t: Translate): string =>
  t('waitingShort', waitingNames(waiting))

/** «Wartet auf Name seit Do. 24. Dezember.», für das Feld */
export const waitingSince = (waiting: Waiting, t: Translate): string =>
  t('waitingSince', waitingNames(waiting), formatDateShort(waiting.sinceMs))
