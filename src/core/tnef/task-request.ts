// Eine Aufgabenanfrage, wie Outlook sie verschickt: `winmail.dat` mit einer eingebetteten Aufgabe
// (V171). Gebaut nach den öffentlichen Beschreibungen MS-OXOTASK und MS-OXTNEF, ohne Paket und
// nicht an Outlook geprüft. Nicht darin: Auszug und Verweis einer Mail, Erinnerung, Ort,
// Wiederholung und die eigenen `X-LINUS-…`-Angaben.
import type { Item } from '../calendar/types'
import { senderName } from '../mail/excerpt'
import { MINUTE_MS } from '../time/days'
import { addDays } from '../time/week'
import { named, PT, prop, type TnefProp, tnefFile } from './write'

/** Die Gruppen benannter Angaben für Aufgaben und für alle Arten von Einträgen */
export const TASK = '00062003-0000-0000-c000-000000000046'
export const COMMON = '00062008-0000-0000-c000-000000000046'

const PR_MESSAGE_CLASS = 0x001a
const PR_SUBJECT = 0x0037
const PR_BODY = 0x1000
const TASK_STATUS = 0x8101
const PERCENT_COMPLETE = 0x8102
const TASK_START_DATE = 0x8104
const TASK_DUE_DATE = 0x8105
const TASK_ESTIMATED_EFFORT = 0x8111
const TASK_STATE = 0x8113
const TASK_COMPLETE = 0x811c
const TASK_OWNER = 0x811f
const TASK_IS_RECURRING = 0x8126
const TASK_OWNERSHIP = 0x8129
const TASK_ACCEPTANCE_STATE = 0x812a
const COMMON_START = 0x8516
const COMMON_END = 0x8517
const TASK_MODE = 0x8518
const TASK_GLOBAL_ID = 0x8519

/** Die Aufgabe ist in eine Anfrage eingebettet */
const MODE_REQUEST = 1
/** Exemplar des Empfängers einer zugewiesenen Aufgabe */
const STATE_ASSIGNEE_COPY = 2
const OWNERSHIP_ASSIGNEE = 2
/** Ob der Empfänger annimmt, ist noch offen */
const ACCEPTANCE_UNKNOWN = 1

/** Der Tag, wie Outlook ihn führt: seine Mitternacht, als wäre sie Weltzeit */
function dayOf(ms: number): Date {
  const local = new Date(ms)
  return new Date(Date.UTC(local.getFullYear(), local.getMonth(), local.getDate()))
}

/** Beginn und Fällig; ohne Dauer nur «Fällig», wie in der Datei im Kalenderformat */
function times({ startMs, endMs, isAllDay }: Item): TnefProp[] {
  if (startMs === null || endMs === null) return []
  const dueMs = isAllDay ? Math.max(startMs, addDays(endMs, -1)) : endMs
  const due = [
    named(TASK, PT.time, TASK_DUE_DATE, dayOf(dueMs)),
    named(COMMON, PT.time, COMMON_END, new Date(dueMs)),
  ]
  if (dueMs <= startMs) return due
  const start = [
    named(TASK, PT.time, TASK_START_DATE, dayOf(startMs)),
    named(COMMON, PT.time, COMMON_START, new Date(startMs)),
  ]
  const minutes = Math.round((endMs - startMs) / MINUTE_MS)
  const effort = isAllDay ? [] : [named(TASK, PT.long, TASK_ESTIMATED_EFFORT, minutes)]
  return [...start, ...due, ...effort]
}

/**
 * Sechzehn Bytes, die für dieselbe Aufgabe immer gleich sind: An ihnen erkennt Outlook, zu
 * welcher Aufgabe eine spätere Anfrage gehört.
 */
function globalId(id: string): Uint8Array {
  const bytes = new Uint8Array(16)
  // Vier Durchgänge einer einfachen Streuung (FNV-1a) mit verschiedenem Anfang
  for (let part = 0; part < 4; part += 1) {
    let hash = (0x811c_9dc5 ^ (part * 0x9e37_79b9)) >>> 0
    for (let index = 0; index < id.length; index += 1) {
      hash = Math.imul(hash ^ id.charCodeAt(index), 0x0100_0193) >>> 0
    }
    bytes.set([hash & 0xff, (hash >>> 8) & 0xff, (hash >>> 16) & 0xff, hash >>> 24], part * 4)
  }
  return bytes
}

/**
 * @param to Die Empfänger, wie eingegeben; der erste gilt als der, dem die Aufgabe gehören wird
 */
export function taskRequestTnef(item: Item, to: string[]): Uint8Array {
  const note = item.descriptionText.trim().replace(/\r?\n/g, '\r\n')
  const task: TnefProp[] = [
    prop(PT.unicode, PR_MESSAGE_CLASS, 'IPM.Task'),
    prop(PT.unicode, PR_SUBJECT, item.title),
    ...(note ? [prop(PT.unicode, PR_BODY, note)] : []),
    named(TASK, PT.long, TASK_STATUS, 0),
    named(TASK, PT.double, PERCENT_COMPLETE, 0),
    named(TASK, PT.flag, TASK_COMPLETE, false),
    ...times(item),
    named(TASK, PT.unicode, TASK_OWNER, senderName(to[0] ?? '')),
    named(TASK, PT.long, TASK_STATE, STATE_ASSIGNEE_COPY),
    named(TASK, PT.long, TASK_OWNERSHIP, OWNERSHIP_ASSIGNEE),
    named(TASK, PT.long, TASK_ACCEPTANCE_STATE, ACCEPTANCE_UNKNOWN),
    named(TASK, PT.flag, TASK_IS_RECURRING, false),
    // Der Wert heisst «eingebettet in eine Anfrage» (MS-OXOTASK 2.2.3.2): Er steht an beiden
    named(COMMON, PT.long, TASK_MODE, MODE_REQUEST),
    named(COMMON, PT.binary, TASK_GLOBAL_ID, globalId(item.id)),
  ]
  return tnefFile({
    messageClass: 'IPM.TaskRequest',
    props: [
      prop(PT.unicode, PR_MESSAGE_CLASS, 'IPM.TaskRequest'),
      named(COMMON, PT.long, TASK_MODE, MODE_REQUEST),
    ],
    embedded: [{ title: item.title, message: { messageClass: 'IPM.Task', props: task } }],
  })
}
