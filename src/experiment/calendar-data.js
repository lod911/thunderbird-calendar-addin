// Experiment calendarData: liest und schreibt die Kalender von Thunderbird und meldet Änderungen.
// Läuft im Innern von Thunderbird mit vollen Rechten. Es reicht nur Daten durch und entscheidet
// nichts; die Form der Objekte steht in src/core/calendar/types.ts.
//
// Geschrieben wird direkt in den Kalender. Mitteilungen an Eingeladene gehen nur hinaus, wenn
// der Aufruf es verlangt, und dann auf dem Weg von Thunderbirds eigenem Kalender
// (`notifyAttendees`).
/* global ExtensionCommon, ExtensionUtils, ChromeUtils, Services, Cc, Ci */

var { cal } = ChromeUtils.importESModule('resource:///modules/calendar/calUtils.sys.mjs')
var { MailServices } = ChromeUtils.importESModule('resource:///modules/MailServices.sys.mjs')
var { CalEvent } = ChromeUtils.importESModule('resource:///modules/CalEvent.sys.mjs')
var { CalTodo } = ChromeUtils.importESModule('resource:///modules/CalTodo.sys.mjs')
var { CalAlarm } = ChromeUtils.importESModule('resource:///modules/CalAlarm.sys.mjs')
var { CalAttendee } = ChromeUtils.importESModule('resource:///modules/CalAttendee.sys.mjs')
var { CalRecurrenceInfo } = ChromeUtils.importESModule(
  'resource:///modules/CalRecurrenceInfo.sys.mjs',
)
var { CalItipMessageSender } = ChromeUtils.importESModule(
  'resource:///modules/CalItipMessageSender.sys.mjs',
)
var { setTimeout, clearTimeout } = ChromeUtils.importESModule(
  'resource://gre/modules/Timer.sys.mjs',
)

const MINUTE_MS = 60_000
const DEFAULT_COLOR = '#57606a'
/** Eigenschaften eines Kalenders, deren Änderung die Oberfläche betrifft */
const SHOWN_PROPERTIES = new Set(['name', 'color', 'disabled', 'readOnly'])
const ATTENDEE_STATUS = { ACCEPTED: 'accepted', DECLINED: 'declined', TENTATIVE: 'tentative' }

const now = () => ChromeUtils.now?.() ?? Date.now()

/**
 * Ganztägige Einträge haben nur ein Datum. Es wird zur Mitternacht in der Zeitzone des Users,
 * damit die Oberfläche es mit `Date` am richtigen Tag zeigt.
 */
const toMs = (date) => {
  if (!date) return null
  if (date.isDate) return new Date(date.year, date.month, date.day).getTime()
  return cal.dtz.dateTimeToJsDate(date).getTime()
}
const toDateTime = (ms) => cal.dtz.jsDateToDateTime(new Date(ms), cal.dtz.defaultTimezone)

/** Kennung eines Vorkommens, gleich gebildet wie in Thunderbirds CalRecurrenceInfo */
const toRecurrenceId = (date) => {
  if (!date) return null
  const { timezone } = date
  return (timezone.isUTC || timezone.isFloating ? date : date.getInTimezone(cal.dtz.UTC)).icalString
}

function describeCalendar(calendar) {
  return {
    id: calendar.id,
    name: calendar.name,
    color: calendar.getProperty('color') || DEFAULT_COLOR,
    type: calendar.type,
    isReadOnly: !cal.acl.isCalendarWritable(calendar),
    isDisabled: Boolean(calendar.getProperty('disabled')),
    supportsTasks: calendar.getProperty('capabilities.tasks.supported') !== false,
    // Der Server verschickt Mitteilungen an Eingeladene von sich aus, sobald sich ein Termin ändert
    notifiesAttendees: Boolean(calendar.getProperty('capabilities.autoschedule.supported')),
    hasSender: senderOf(calendar) !== null,
    // Nur ein ausdrücklich abgewählter Kalender gilt als ausgeblendet; ohne Angabe bleibt er sichtbar
    isShownInThunderbird: calendar.getProperty('calendar-main-in-composite') !== false,
  }
}

function describeReminders(item, startMs, endMs) {
  if (startMs === null) return []
  return item.getAlarms().flatMap((alarm) => {
    let alarmMs
    if (alarm.related === Ci.calIAlarm.ALARM_RELATED_ABSOLUTE) alarmMs = toMs(alarm.alarmDate)
    else {
      const base = alarm.related === Ci.calIAlarm.ALARM_RELATED_END ? endMs : startMs
      alarmMs = base + alarm.offset.inSeconds * 1000
    }
    return alarmMs === null ? [] : [{ minutesBefore: Math.round((startMs - alarmMs) / MINUTE_MS) }]
  })
}

const startOf = (item) => (item.isTodo() ? item.entryDate : item.startDate)
const dayOf = (ms) => {
  const date = new Date(ms)
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}

/** Die Wiederholungen, die das seitliche Feld anbietet: Takt und Abstand */
const REPEAT_RULES = {
  daily: ['DAILY', 1],
  weekly: ['WEEKLY', 1],
  biweekly: ['WEEKLY', 2],
  monthly: ['MONTHLY', 1],
  yearly: ['YEARLY', 1],
}
const RULE_PARTS = [
  'BYSECOND',
  'BYMINUTE',
  'BYHOUR',
  'BYDAY',
  'BYMONTHDAY',
  'BYYEARDAY',
  'BYWEEKNO',
  'BYMONTH',
  'BYSETPOS',
]

/** Die Regel einer Serie, wenn sie die einzige ist; gestrichene Tage zählen nicht mit */
function singleRule(info) {
  const positive = info.getRecurrenceItems().filter((entry) => !entry.isNegative)
  // Ein einzelnes Datum (RDATE) ist keine Regel: Ihm fehlt der Takt
  return positive.length === 1 && typeof positive[0].getComponent === 'function'
    ? positive[0]
    : null
}

/**
 * Die Wiederholung in der Form des seitlichen Feldes. Alles, was es dort nicht gibt (eine Anzahl,
 * «jeden zweiten Dienstag», mehrere Regeln), heisst `custom` und bleibt beim Schreiben stehen.
 */
function describeRepeat(parent) {
  const info = parent.recurrenceInfo
  if (!info) return { repeat: 'none', repeatUntilMs: null, repeatRule: null }
  const rule = singleRule(info)
  const start = startOf(parent)
  const repeatRule = rule && start ? describeRule(rule, start) : null
  return { ...describePreset(rule, start), repeatRule }
}

const FREQUENCIES = { DAILY: 'daily', WEEKLY: 'weekly', MONTHLY: 'monthly', YEARLY: 'yearly' }
const RULE_TYPES = Object.fromEntries(
  Object.entries(FREQUENCIES).map(([type, name]) => [name, type]),
)

/**
 * Die eigene Regel, wie der Dialog «Wiederholung» sie kennt (core/calendar/repeat-rule.ts):
 * Takt, Wochentage, n-ter Wochentag, Ende. `null`: Die Regel sagt mehr, als der Dialog abbildet;
 * sie bleibt beim Schreiben stehen, solange der Dialog sie nicht ersetzt.
 */
function describeRule(rule, start) {
  const frequency = FREQUENCIES[rule.type]
  if (!frequency) return null
  const parts = Object.fromEntries(RULE_PARTS.map((part) => [part, rule.getComponent(part)]))
  const isOnly = (...allowed) =>
    RULE_PARTS.every((part) => allowed.includes(part) || parts[part].length === 0)
  const isStartDay = parts.BYMONTHDAY.length === 0 || String(parts.BYMONTHDAY) === String(start.day)
  const isStartMonth =
    parts.BYMONTH.length === 0 || String(parts.BYMONTH) === String(start.month + 1)
  // «am zweiten Dienstag»: ein einziger Wochentag mit Stelle, und zwar der des Beginns
  const position = (() => {
    if (parts.BYDAY.length !== 1 || parts.BYMONTHDAY.length > 0) return null
    const value = parts.BYDAY[0]
    const nth = Math.trunc(value / 8)
    const isOwnDay = Math.abs(value) % 8 === start.weekday + 1
    // Die Stelle muss zum Beginn passen: Der Dialog liest sie vom Beginn ab
    const isOwnPlace =
      nth === -1 ? start.day + 7 > start.endOfMonth.day : nth === Math.ceil(start.day / 7)
    return isOwnDay && isOwnPlace && nth <= 4 ? nth : null
  })()
  let weekdays = []
  let weekdayPosition = null
  if (frequency === 'daily') {
    if (!isOnly()) return null
  } else if (frequency === 'weekly') {
    if (!isOnly('BYDAY') || parts.BYDAY.some((day) => day < 1 || day > 7)) return null
    const days = [...new Set([...parts.BYDAY.map((day) => day - 1), start.weekday])]
    // Montag zuerst; nur der Wochentag des Beginns heisst «keine eigenen Wochentage»
    weekdays = days.length > 1 ? days.sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)) : []
  } else if (parts.BYDAY.length > 0) {
    const allowed = frequency === 'yearly' ? ['BYDAY', 'BYMONTH'] : ['BYDAY']
    if (!isOnly(...allowed) || position === null || !isStartMonth) return null
    // Ohne Monat hiesse die jährliche Regel «am zweiten Dienstag des Jahres»
    if (frequency === 'yearly' && parts.BYMONTH.length === 0) return null
    weekdayPosition = position
  } else {
    const allowed = frequency === 'yearly' ? ['BYMONTHDAY', 'BYMONTH'] : ['BYMONTHDAY']
    if (!isOnly(...allowed) || !isStartDay || !isStartMonth) return null
  }
  const end = rule.isByCount
    ? { kind: 'count', count: rule.count }
    : rule.untilDate
      ? { kind: 'until', untilMs: dayOf(toMs(rule.untilDate)) }
      : { kind: 'never' }
  return { frequency, interval: rule.interval, weekdays, weekdayPosition, end }
}

/** Die Vorgabe des seitlichen Feldes («Alle 2 Wochen»), der die Regel entspricht; sonst `custom` */
function describePreset(rule, start) {
  const custom = { repeat: 'custom', repeatUntilMs: null }
  if (!rule || !start || rule.isByCount) return custom
  const repeat = Object.keys(REPEAT_RULES).find((name) => {
    const [type, interval] = REPEAT_RULES[name]
    return rule.type === type && rule.interval === interval
  })
  // Was die Regel ausdrücklich nennt, darf nur wiederholen, was der Beginn ohnehin sagt
  const implied = {
    WEEKLY: { BYDAY: start.weekday + 1 },
    MONTHLY: { BYMONTHDAY: start.day },
    YEARLY: { BYMONTH: start.month + 1, BYMONTHDAY: start.day },
  }[rule.type]
  const isPlain = RULE_PARTS.every((part) => {
    const values = rule.getComponent(part)
    return values.length === 0 || (values.length === 1 && values[0] === implied?.[part])
  })
  if (!repeat || !isPlain) return custom
  return { repeat, repeatUntilMs: rule.untilDate ? dayOf(toMs(rule.untilDate)) : null }
}

/**
 * Mailverweis (Message-ID) und Auszug der Mail, aus der der Eintrag entstand. Den Auszug liefert
 * das Add-in prozentkodiert; hier wird er nur abgelegt.
 */
const MAIL_ID = 'X-LINUS-MAIL-ID'
const MAIL_EXCERPT = 'X-LINUS-MAIL-EXCERPT'
/** «wartet auf …» an einer zugewiesenen Aufgabe (V172); kodiert vom Add-in, hier nur abgelegt */
const WAITING = 'X-LINUS-WAITING'
/** Verknüpfte Termine tragen dieselbe Kennung */
const LINK = 'X-LINUS-LINK'

function setText(item, name, value) {
  if (value) item.setProperty(name, value)
  else item.deleteProperty(name)
}

/** Beginn und Ende eines Eintrags; eine Aufgabe nur mit «fällig» beginnt und endet dort */
function spanOf(item) {
  const isTask = item.isTodo()
  const start = isTask ? item.entryDate : item.startDate
  const end = isTask ? item.dueDate : item.endDate
  const first = start ?? end
  return { isTask, first, startMs: toMs(first), endMs: toMs(end ?? start) }
}

function describeItem(item) {
  const { isTask, first, startMs, endMs } = spanOf(item)
  // Der Termin einer Einladung aus einer Mail steht noch in keinem Kalender
  const { calendar } = item
  return {
    id: item.id,
    calendarId: calendar?.id ?? '',
    type: isTask ? 'task' : 'event',
    title: item.title ?? '',
    startMs,
    endMs,
    isAllDay: Boolean(first?.isDate),
    timezone: first?.timezone.tzid ?? null,
    isCompleted: isTask && item.isCompleted,
    completedMs:
      isTask && item.completedDate ? cal.dtz.dateTimeToJsDate(item.completedDate).getTime() : null,
    percentComplete: isTask ? item.percentComplete : 0,
    recurrenceId: toRecurrenceId(item.recurrenceId),
    isSeries: Boolean(item.parentItem.recurrenceInfo),
    ...describeRepeat(item.parentItem),
    location: item.getProperty('LOCATION') ?? '',
    descriptionText: item.descriptionText ?? '',
    descriptionHtml: item.descriptionHTML ?? '',
    mailId: item.getProperty(MAIL_ID) ?? '',
    mailExcerpt: item.getProperty(MAIL_EXCERPT) ?? '',
    waiting: item.getProperty(WAITING) ?? '',
    linkId: item.getProperty(LINK) ?? null,
    isProvisional: !isTask && item.getProperty('STATUS') === 'TENTATIVE',
    reminders: describeReminders(item, startMs, endMs),
    attendees: describeAttendees(item),
    isInvitation: cal.itip.isInvitation(item),
    ownStatus: calendar ? ownStatus(item, calendar) : null,
    isFree: item.getProperty('TRANSP') === 'TRANSPARENT',
    isCancelled: item.getProperty('STATUS') === 'CANCELLED',
    isOrganizer: calendar ? isOrganizer(item) : false,
    lastModifiedMs: toMs(item.lastModifiedTime),
    isReadOnly:
      !calendar || !cal.acl.isCalendarWritable(calendar) || !cal.acl.userCanModifyItem(item),
  }
}

/**
 * @param keep Wählt unter Thunderbirds Einträgen aus, bevor sie beschrieben werden: Das
 *   Beschreiben kostet je Eintrag, und Thunderbird liefert zu jedem Zeitraum auch alle offenen
 *   Aufgaben ohne Datum.
 */
async function readItems(calendar, filter, start, end, keep = null) {
  const items = []
  for await (const chunk of cal.iterate.streamValues(calendar.getItems(filter, 0, start, end))) {
    items.push(...(keep ? chunk.filter(keep) : chunk))
  }
  return items.map(describeItem)
}

/** So viele abgehakte Vorkommen hintereinander werden höchstens übersprungen */
const SERIES_STEPS = 500

/**
 * Die Zeile einer Serie von Aufgaben im Tab «Linus-Aufgaben»: das Vorkommen nach dem zuletzt
 * abgehakten, ohne Abgehaktes das erste. Gibt es danach keines mehr, das zuletzt abgehakte.
 * Eine einzelne Aufgabe ist ihre eigene Zeile.
 */
function seriesRow(parent) {
  const info = parent.recurrenceInfo
  if (!info || parent.isCompleted) return parent
  let lastDone = null
  for (const id of info.getExceptionIds()) {
    const exception = info.getExceptionFor(id)
    if (!exception?.isCompleted) continue
    if (!lastDone || id.compare(lastDone.recurrenceId) > 0) lastDone = exception
  }
  let from = lastDone?.recurrenceId
  if (!from) {
    // Knapp vor dem Beginn: Das erste Vorkommen ist das nächste danach
    from = parent.recurrenceStartDate.clone()
    if (from.isDate) from.day -= 1
    else from.second -= 1
  }
  let next = info.getNextOccurrence(from)
  for (let step = 0; next?.isCompleted && step < SERIES_STEPS; step += 1) {
    next = info.getNextOccurrence(next.recurrenceId)
  }
  return next ?? lastDone ?? parent
}

/**
 * Fehler beim Schreiben. Die Meldung beginnt mit einem festen Kennwort, aus dem
 * src/platform/calendar-data.ts den Text für den User macht.
 */
class DataError extends Error {
  constructor(code, detail = '') {
    super(detail ? `${code}: ${detail}` : code)
  }
}

const toDay = (ms) => {
  const local = new Date(ms)
  const date = cal.createDateTime()
  date.resetTo(local.getFullYear(), local.getMonth(), local.getDate(), 0, 0, 0, cal.dtz.floating)
  date.isDate = true
  return date
}
/** Uhrzeit in der Zeitzone, die der Eintrag schon hatte */
const toTime = (ms, like) => {
  const zone = like && !like.isDate ? like.timezone : null
  const date = toDateTime(ms)
  return zone && !zone.isFloating ? date.getInTimezone(zone) : date
}

function applyTimes(item, changes) {
  if (!('startMs' in changes || 'endMs' in changes || 'isAllDay' in changes)) return
  const isTask = item.isTodo()
  const oldStart = isTask ? item.entryDate : item.startDate
  const oldEnd = isTask ? item.dueDate : item.endDate
  const startMs = 'startMs' in changes ? changes.startMs : toMs(oldStart ?? oldEnd)
  const endMs = 'endMs' in changes ? changes.endMs : (toMs(oldEnd ?? oldStart) ?? startMs)
  const isAllDay = changes.isAllDay ?? Boolean((oldStart ?? oldEnd)?.isDate)
  if (startMs === null && endMs === null && isTask) {
    item.entryDate = null
    item.dueDate = null
    return
  }
  if (typeof startMs !== 'number' || typeof endMs !== 'number' || endMs < startMs) {
    throw new DataError('invalid-item', 'Beginn und Ende passen nicht zusammen')
  }
  const start = isAllDay ? toDay(startMs) : toTime(startMs, oldStart ?? oldEnd)
  const end = isAllDay ? toDay(endMs) : toTime(endMs, oldEnd ?? oldStart)
  if (!isTask) {
    setSeriesStart(item, 'startDate', start)
    item.endDate = end
  } else if (!oldStart && oldEnd && startMs === endMs) {
    // Eine Aufgabe mit nur einem Fälligkeitsdatum bekommt keinen Beginn dazu
    item.dueDate = end
  } else {
    setSeriesStart(item, 'entryDate', start)
    item.dueDate = end
  }
}

/**
 * Setzt den Beginn; bei einer Serie wandern Auslassungen, Ausnahmen und Enddatum nach der Uhr mit.
 * Thunderbird verschiebt sie um die verstrichene Zeit: Liegt eine Zeitumstellung zwischen altem
 * und neuem Beginn, träfen sie ihr Vorkommen um eine Stunde nicht mehr.
 */
function setSeriesStart(item, field, start) {
  const info = item.recurrenceInfo
  const oldStart = item[field]
  if (!info || !oldStart || oldStart.isDate || start.isDate) {
    item[field] = start
    return
  }
  const zone = start.timezone
  const step = toClock(toMs(start), zone) - toClock(toMs(oldStart), zone)
  const moved = (date) =>
    toDateTime(fromClock(toClock(toMs(date), zone) + step, zone)).getInTimezone(date.timezone)
  const entries = info.getRecurrenceItems().flatMap((entry) => {
    const key = entry.date ? 'date' : 'untilDate'
    if (key === 'untilDate' && entry.isByCount) return []
    const date = entry[key]
    return date && !date.isDate ? [{ entry, key, date: moved(date) }] : []
  })
  const exceptions = info.getExceptionIds().map((id) => {
    const exception = info.getExceptionFor(id).clone()
    if (!id.isDate) exception.recurrenceId = moved(id)
    return exception
  })
  item[field] = start
  for (const { entry, key, date } of entries) entry[key] = date
  for (const id of info.getExceptionIds()) info.removeExceptionFor(id)
  for (const exception of exceptions) info.modifyException(exception, true)
}

function applyReminders(item, reminders) {
  item.clearAlarms()
  for (const { minutesBefore } of reminders) {
    const alarm = new CalAlarm()
    alarm.action = 'DISPLAY'
    alarm.related = Ci.calIAlarm.ALARM_RELATED_START
    alarm.offset = cal.createDuration(
      `${minutesBefore < 0 ? '' : '-'}PT${Math.abs(minutesBefore)}M`,
    )
    item.addAlarm(alarm)
  }
}

const CHANGEABLE = new Set([
  'title',
  'startMs',
  'endMs',
  'isAllDay',
  'location',
  'descriptionText',
  'descriptionHtml',
  'mailId',
  'mailExcerpt',
  'waiting',
  'linkId',
  'isProvisional',
  'reminders',
  'isCompleted',
  'percentComplete',
  'attendees',
  'repeat',
  'repeatUntilMs',
  'repeatRule',
])

/** Die Absenderadresse des Kalenders, sonst die des Standardkontos; `null`, wenn es keine gibt */
function senderOf(calendar) {
  const id = calendar.getProperty('organizerId')
  if (id) return { id, name: calendar.getProperty('organizerCN') }
  const identity =
    calendar.getProperty('imip.identity')?.QueryInterface(Ci.nsIMsgIdentity) ??
    MailServices.accounts.defaultAccount?.defaultIdentity
  return identity?.email ? { id: `mailto:${identity.email}`, name: identity.fullName } : null
}

/** Der Benutzer als Organisator: mit der Adresse, die zum Kalender gehört */
function ownOrganizer(calendar) {
  const sender = senderOf(calendar)
  if (!sender) return null
  const { id, name } = sender
  const organizer = new CalAttendee()
  organizer.id = id
  if (name) organizer.commonName = name
  organizer.isOrganizer = true
  organizer.role = 'CHAIR'
  organizer.participationStatus = 'ACCEPTED'
  return organizer
}

/**
 * Gleicht die Teilnehmer mit der Liste ab: Wer fehlt, fällt weg; wer bleibt, bleibt unberührt
 * samt Stand und unbekannten Angaben; wer dazukommt, gilt als eingeladen.
 */
function applyAttendees(item, attendees, calendar) {
  const wanted = new Map(
    attendees
      .filter(({ email }) => email?.trim())
      .map((attendee) => [`mailto:${attendee.email.trim().toLowerCase()}`, attendee]),
  )
  for (const attendee of item.getAttendees()) {
    if (!wanted.delete(attendee.id?.toLowerCase())) item.removeAttendee(attendee)
  }
  for (const [id, { name }] of wanted) {
    const attendee = new CalAttendee()
    attendee.id = id
    if (name) attendee.commonName = name
    attendee.role = 'REQ-PARTICIPANT'
    attendee.participationStatus = 'NEEDS-ACTION'
    attendee.rsvp = 'TRUE'
    item.addAttendee(attendee)
  }
  // Wer als Erster jemanden einlädt, wird Organisator; sonst wüsste niemand, wem er antwortet
  if (item.getAttendees().length > 0 && !item.organizer && calendar) {
    const organizer = ownOrganizer(calendar)
    if (organizer) item.organizer = organizer
  }
}

/** Setzt die Regel der Serie neu; gestrichene Tage und geänderte Vorkommen bleiben */
function applyRepeat(item, changes) {
  const hasRule = 'repeatRule' in changes
  if (!(hasRule || 'repeat' in changes || 'repeatUntilMs' in changes)) return
  if (item.recurrenceId) {
    throw new DataError('invalid-item', 'Die Wiederholung gilt für die ganze Serie')
  }
  if (hasRule) return applyRule(item, changes.repeatRule)
  const current = describeRepeat(item)
  const repeat = changes.repeat ?? current.repeat
  if (repeat === 'none') {
    item.recurrenceInfo = null
    return
  }
  const frequency = REPEAT_RULES[repeat]
  if (!frequency) throw new DataError('invalid-item', `Unbekannte Wiederholung: ${repeat}`)
  const start = startOf(item)
  if (!start) throw new DataError('invalid-item', 'Eine Wiederholung braucht ein Datum')
  const untilMs = 'repeatUntilMs' in changes ? changes.repeatUntilMs : current.repeatUntilMs
  const rule = cal.createRecurrenceRule()
  ;[rule.type, rule.interval] = frequency
  if (typeof untilMs === 'number') setUntil(rule, start, untilMs)
  setSeriesRule(item, rule)
}

/** «bis» schliesst den genannten Tag ein */
function setUntil(rule, start, untilMs) {
  if (dayOf(untilMs) < dayOf(toMs(start))) {
    throw new DataError('invalid-item', 'Die Wiederholung endet vor dem Beginn')
  }
  const lastMoment = new Date(dayOf(untilMs))
  lastMoment.setHours(23, 59, 59)
  rule.untilDate = start.isDate
    ? toDay(untilMs)
    : toDateTime(lastMoment.getTime()).getInTimezone(cal.dtz.UTC)
}

/** Ersetzt die Regel der Serie; gestrichene Tage und geänderte Vorkommen bleiben */
function setSeriesRule(item, rule) {
  const info = item.recurrenceInfo ?? new CalRecurrenceInfo(item)
  for (const entry of info.getRecurrenceItems()) {
    if (!entry.isNegative) info.deleteRecurrenceItem(entry)
  }
  info.appendRecurrenceItem(rule)
  item.recurrenceInfo = info
}

const isWhole = (value, min, max) => Number.isInteger(value) && value >= min && value <= max

/** Setzt die eigene Regel aus dem Dialog «Wiederholung»; `null` nimmt die Wiederholung weg */
function applyRule(item, repeatRule) {
  if (repeatRule === null) {
    item.recurrenceInfo = null
    return
  }
  const { frequency, interval, weekdays, weekdayPosition, end } = repeatRule ?? {}
  const type = RULE_TYPES[frequency]
  const isValid =
    type &&
    isWhole(interval, 1, 999) &&
    Array.isArray(weekdays) &&
    weekdays.every((day) => isWhole(day, 0, 6)) &&
    (weekdayPosition === null || isWhole(weekdayPosition, 1, 4) || weekdayPosition === -1) &&
    ['never', 'until', 'count'].includes(end?.kind)
  if (!isValid) throw new DataError('invalid-item', 'Ungültige Wiederholung')
  const start = startOf(item)
  if (!start) throw new DataError('invalid-item', 'Eine Wiederholung braucht ein Datum')
  const rule = cal.createRecurrenceRule()
  rule.type = type
  rule.interval = interval
  // Thunderbird zählt die Wochentage ab 1 (Sonntag); die Stelle steckt im Vielfachen von 8
  const ownDay = start.weekday + 1
  if (frequency === 'weekly' && weekdays.length > 0) {
    const days = [...new Set([...weekdays.map((day) => day + 1), ownDay])].sort((a, b) => a - b)
    if (days.length > 1) rule.setComponent('BYDAY', days)
  }
  if ((frequency === 'monthly' || frequency === 'yearly') && weekdayPosition !== null) {
    const value = Math.abs(weekdayPosition) * 8 + ownDay
    rule.setComponent('BYDAY', [weekdayPosition < 0 ? -value : value])
    if (frequency === 'yearly') rule.setComponent('BYMONTH', [start.month + 1])
  }
  if (end.kind === 'count') {
    if (!isWhole(end.count, 1, 999)) throw new DataError('invalid-item', 'Ungültige Anzahl')
    rule.count = end.count
  } else if (end.kind === 'until') {
    if (typeof end.untilMs !== 'number') throw new DataError('invalid-item', 'Ungültiges Ende')
    setUntil(rule, start, end.untilMs)
  }
  setSeriesRule(item, rule)
}

/**
 * Formatiert: Thunderbird liest ALTREP und schreibt die Textfassung selbst mit, Outlook liest
 * X-ALT-DESC, alle anderen den Text. Reiner Text: Beide formatierten Fassungen fallen weg.
 */
function setDescription(item, html, text) {
  item.deleteProperty('X-ALT-DESC')
  if (!html) {
    item.descriptionText = text ?? ''
    return
  }
  item.descriptionHTML = html
  item.setProperty('X-ALT-DESC', html)
  item.setPropertyParameter('X-ALT-DESC', 'FMTTYPE', 'text/html')
}

/**
 * Setzt nur die genannten Felder; alles andere am Eintrag bleibt, wie es ist.
 * @param calendar Der Kalender, in dem der Eintrag liegen wird
 */
function applyChanges(item, changes, calendar = item.calendar) {
  const unknown = Object.keys(changes).filter((name) => !CHANGEABLE.has(name))
  if (unknown.length > 0) throw new DataError('invalid-item', `Unbekannt: ${unknown.join(', ')}`)
  if ('title' in changes) item.title = changes.title
  if ('location' in changes) {
    if (changes.location) item.setProperty('LOCATION', changes.location)
    else item.deleteProperty('LOCATION')
  }
  if ('descriptionHtml' in changes) setDescription(item, changes.descriptionHtml, '')
  else if ('descriptionText' in changes) setDescription(item, '', changes.descriptionText)
  if ('mailId' in changes) setText(item, MAIL_ID, changes.mailId)
  if ('mailExcerpt' in changes) setText(item, MAIL_EXCERPT, changes.mailExcerpt)
  if ('waiting' in changes) setText(item, WAITING, changes.waiting)
  if ('linkId' in changes) setText(item, LINK, changes.linkId)
  if ('reminders' in changes) applyReminders(item, changes.reminders)
  if (item.isTodo()) {
    if ('isCompleted' in changes) item.isCompleted = changes.isCompleted
    if ('percentComplete' in changes) item.percentComplete = changes.percentComplete
  } else {
    if ('attendees' in changes) applyAttendees(item, changes.attendees, calendar)
    if ('isProvisional' in changes)
      item.setProperty('STATUS', changes.isProvisional ? 'TENTATIVE' : 'CONFIRMED')
  }
  applyTimes(item, changes)
  applyRepeat(item, changes)
}

function findCalendar(calendarId, userMay) {
  const calendar = cal.manager.getCalendarById(calendarId)
  if (!calendar) throw new DataError('calendar-not-found')
  if (!cal.acl.isCalendarWritable(calendar)) {
    const isOnlyOffline =
      Services.io.offline && !calendar.readOnly && !calendar.getProperty('disabled')
    throw new DataError(isOnlyOffline ? 'offline' : 'calendar-read-only')
  }
  if (userMay && !userMay(calendar)) throw new DataError('calendar-read-only')
  return calendar
}

/** Sucht den Eintrag und, falls die Kennung ein Vorkommen nennt, dieses Vorkommen der Serie */
async function findItem(calendar, { id, recurrenceId }, scope) {
  const parent = await calendar.getItem(id)
  if (!parent) throw new DataError('item-not-found')
  if (!parent.recurrenceInfo) return { parent, occurrence: null }
  if (!recurrenceId) {
    // Sonst träfe eine Änderung, die nur einem Vorkommen gilt, die ganze Serie
    if (scope === 'this') throw new DataError('invalid-item', 'Das Vorkommen der Serie fehlt')
    return { parent, occurrence: null }
  }
  let date = cal.createDateTime(recurrenceId)
  const zone = parent.recurrenceStartDate?.timezone
  // In Weltzeit gerechnet endete ein Vorkommen in der Nacht der Zeitumstellung 1 h daneben
  if (date.timezone.isUTC && !date.isDate && zone && !zone.isFloating) {
    date = date.getInTimezone(zone)
  }
  const after = date.clone()
  if (date.isDate) after.day += 1
  else after.second += 1
  const info = parent.recurrenceInfo
  if (!info.getExceptionFor(date) && info.getOccurrenceDates(date, after, 1).length === 0) {
    throw new DataError('item-not-found', 'Dieses Vorkommen gibt es in der Serie nicht')
  }
  return { parent, occurrence: info.getOccurrenceFor(date) }
}

/**
 * Der eine Eintrag, wie `getItems` ihn beschriebe (K12.15). Eine Serie ohne genanntes Vorkommen:
 * bei Aufgaben das Vorkommen, das der Tab «Linus-Aufgaben» als ihre Zeile zeigt; bei Terminen
 * das nächste ab jetzt, sonst das letzte.
 * @returns `null`: Den Kalender oder den Eintrag gibt es nicht, oder der Kalender ist abgeschaltet
 */
async function lookUpItem({ calendarId, id, recurrenceId }) {
  const calendar = cal.manager.getCalendarById(calendarId)
  if (!calendar || calendar.getProperty('disabled')) return null
  const parent = await calendar.getItem(id)
  if (!parent) return null
  const info = parent.recurrenceInfo
  if (!info) return describeItem(parent)
  if (recurrenceId) {
    try {
      const { occurrence } = await findItem(calendar, { id, recurrenceId })
      return describeItem(occurrence ?? parent)
    } catch {
      // Dieses Vorkommen gibt es nicht, oder seine Kennung ist kein Zeitpunkt
      return null
    }
  }
  if (parent.isTodo()) return describeItem(seriesRow(parent))
  const from = cal.dtz.now()
  return describeItem(
    nextOccurrence(info, from) ??
      info.getOccurrences(parent.recurrenceStartDate, from, 0).at(-1) ??
      parent,
  )
}

/** So weit voraus wird das nächste Vorkommen gesucht: erst nah, dann weiter (Tage) */
const NEXT_WITHIN_DAYS = [45, 400, 4000]

/**
 * Das nächste Vorkommen ab `from`, gezählt wie `getItems` zählt: `getNextOccurrence` verschiebt
 * Serien ohne Zeitzone um deren Abstand zur Weltzeit, und ohne Ende des Zeitraums zählt
 * Thunderbird gar nicht.
 */
function nextOccurrence(info, from) {
  for (const days of NEXT_WITHIN_DAYS) {
    const until = from.clone()
    until.day += days
    const [next] = info.getOccurrences(from, until, 1)
    if (next) return next
  }
  return null
}

/** Was die Uhr in dieser Zeitzone zeigt, als Zahl: Ein Tag hat so immer 24 Stunden */
const toClock = (ms, zone) => {
  const { year, month, day, hour, minute, second } = toDateTime(ms).getInTimezone(zone)
  return Date.UTC(year, month, day, hour, minute, second)
}
const fromClock = (clock, zone) => {
  const time = new Date(clock)
  const date = cal.createDateTime()
  date.resetTo(
    time.getUTCFullYear(),
    time.getUTCMonth(),
    time.getUTCDate(),
    time.getUTCHours(),
    time.getUTCMinutes(),
    time.getUTCSeconds(),
    zone,
  )
  return toMs(date)
}

/**
 * Für «alle Vorkommen»: der Schritt, um den das Vorkommen wandert, gilt für die ganze Serie.
 * Gerechnet wird mit der Uhrzeit, denn die Umstellung auf Sommerzeit kann zwischen dem ersten
 * Vorkommen und dem verschobenen liegen.
 */
function shiftToSeries(changes, occurrence, parent) {
  const [from, to] = [describeItem(occurrence), describeItem(parent)]
  const isAllDay = changes.isAllDay ?? from.isAllDay
  const { first } = spanOf(parent)
  const hasOwnZone = !isAllDay && first && !first.isDate && !first.timezone.isFloating
  const zone = hasOwnZone ? first.timezone : cal.dtz.defaultTimezone
  const clock = (ms) => toClock(ms, zone)
  const shifted = { ...changes }
  let begin = clock(to.startMs)
  if (typeof changes.startMs === 'number') {
    begin += clock(changes.startMs) - clock(from.startMs)
    shifted.startMs = fromClock(begin, zone)
  }
  if (typeof changes.endMs === 'number') {
    // Thunderbird zählt die verstrichene Zeit des ersten Vorkommens nach der Uhr zu jedem Beginn.
    // Sie muss darum gleich bleiben, auch wenn die Serie in der Nacht einer Umstellung beginnt.
    const endMs = to.endMs ?? to.startMs
    const duration = isAllDay ? clock(endMs) - clock(to.startMs) : endMs - to.startMs
    // Eine Ausnahme kann länger dauern als die Serie: Es zählt, um wie viel sich ihre Dauer ändert
    const length = clock(changes.endMs) - clock(changes.startMs ?? from.startMs)
    const step = length - (clock(from.endMs) - clock(from.startMs))
    // Umgewandelt (ganztägig, mit Uhrzeit) oder so gekürzt, dass nichts bliebe: die neue Dauer
    const takesLength = isAllDay !== from.isAllDay || (step !== 0 && duration + step <= 0)
    const newDuration = takesLength ? length : duration + step
    shifted.endMs = isAllDay
      ? fromClock(begin + newDuration, zone)
      : (shifted.startMs ?? to.startMs) + newDuration
  }
  return shifted
}

/** Führt das Speichern aus und übersetzt Thunderbirds Fehler in ein Kennwort */
async function store(save) {
  try {
    return await save()
  } catch (error) {
    if (error instanceof DataError) throw error
    const codes = {
      [Ci.calIErrors.CAL_IS_READONLY]: 'calendar-read-only',
      [Ci.calIErrors.OPERATION_CANCELLED]: 'conflict',
    }
    throw new DataError(codes[error?.result] ?? 'failed', error?.message ?? String(error))
  }
}

const organizerId = (item) => (item.organizer ?? item.parentItem?.organizer)?.id?.toLowerCase()

/**
 * Die Teilnehmer. Server führen den Organisator oft selbst als Teilnehmer; er trägt dann
 * `isOrganizer`, damit er nicht als Eingeladener zählt.
 */
function describeAttendees(item) {
  const organizer = organizerId(item)
  return item.getAttendees().map((attendee) => ({
    name: attendee.commonName ?? '',
    email: (attendee.id ?? '').replace(/^mailto:/i, ''),
    status: ATTENDEE_STATUS[attendee.participationStatus] ?? 'pending',
    ...(organizer && attendee.id?.toLowerCase() === organizer ? { isOrganizer: true } : {}),
  }))
}

/** Die eigene Antwort auf eine Einladung; `null`, wenn der Benutzer nicht eingeladen ist (V151) */
function ownStatus(item, calendar) {
  if (!cal.itip.isInvitation(item)) return null
  const attendee = cal.itip.getInvitedAttendee(item, calendar)
  return ATTENDEE_STATUS[attendee?.participationStatus] ?? 'pending'
}

const SEND_FLAG = 'X-MOZ-SEND-INVITATIONS'

/** Hat der Benutzer selbst eingeladen? Ohne Organisator gilt der Termin als seiner. */
function isOwnInvitation(item) {
  const id = organizerId(item)
  if (!id) return true
  if (item.calendar.getProperty('organizerId')?.toLowerCase() === id) return true
  return MailServices.accounts.allIdentities.some(
    (identity) => identity.email && `mailto:${identity.email.toLowerCase()}` === id,
  )
}

/** Der Benutzer hat andere eingeladen: Ändern und Löschen betreffen die Eingeladenen */
function isOrganizer(item) {
  return item.getAttendees().length > 0 && !cal.itip.isInvitation(item) && isOwnInvitation(item)
}

function withSendFlag(item, value) {
  const [stamp, lastModified] = [item.stampTime, item.lastModifiedTime]
  const copy = item.clone()
  copy.setProperty(SEND_FLAG, value)
  // Sonst gälte die Kopie als soeben geändert, und Thunderbird sähe bei kleinen Änderungen
  // (Titel, Beschreibung) keinen Unterschied zur alten Fassung
  copy.setProperty('DTSTAMP', stamp)
  copy.setProperty('LAST-MODIFIED', lastModified)
  return copy
}

/**
 * Verständigt nach dem Speichern die Eingeladenen, aber nur mit `notify`: Der User hat in der
 * Oberfläche Ja gewählt. Ohne dieses Ja geht nichts hinaus.
 *
 * Der Versand nimmt Thunderbirds eigenen Weg: Einladung oder Änderung (REQUEST), Absage
 * (CANCEL), und als Eingeladener die Antwort an den Organisator (REPLY). Benachrichtigt der
 * Server selbst, schickt Thunderbird nichts doppelt. Auch mit Ja geht nichts hinaus, wenn ein
 * anderer eingeladen hat und der Benutzer nicht eingeladen ist.
 */
function notifyAttendees(operation, item, oldItem, notify) {
  if (!notify) return
  try {
    const hasAttendees = [item, oldItem].some((entry) => entry?.getAttendees().length > 0)
    if (!hasAttendees) return
    let [current, original] = [item, oldItem]
    if (!cal.itip.isInvitation(item)) {
      if (!isOwnInvitation(item)) return
      // Das Ja von eben gilt vor einer früheren Abwahl von «Teilnehmer benachrichtigen»
      current = withSendFlag(item, 'TRUE')
      original = oldItem && withSendFlag(oldItem, 'TRUE')
    }
    cal.itip.checkAndSend(Ci.calIOperationListener[operation], current, original, {
      responseMode: Ci.calIItipItem.AUTO,
    })
  } catch (error) {
    // Der Eintrag ist gespeichert; ein Fehler beim Verständigen macht das nicht ungeschehen
    console.error('Linus-Kalender: Mitteilung an Eingeladene fehlgeschlagen', error)
  }
}

/** Der neue Eintrag, geprüft, aber noch nicht gespeichert */
function prepareNew({ calendarId, type, ...fields }) {
  const calendar = findCalendar(calendarId, cal.acl.userCanAddItemsToCalendar)
  const isTask = type === 'task'
  if (isTask && calendar.getProperty('capabilities.tasks.supported') === false) {
    throw new DataError('invalid-item', 'Dieser Kalender nimmt keine Aufgaben auf')
  }
  if (!isTask && typeof fields.startMs !== 'number') {
    throw new DataError('invalid-item', 'Ein Termin braucht einen Beginn')
  }
  const item = isTask ? new CalTodo() : new CalEvent()
  item.id = cal.getUUID()
  applyChanges(item, fields, calendar)
  return { calendar, item }
}

async function addItem(draft, notify) {
  const { calendar, item } = prepareNew(draft)
  const saved = await store(() => calendar.addItem(item))
  notifyAttendees('ADD', saved, null, notify)
  return describeItem(saved)
}

/**
 * Legt alle Einträge an oder keinen: Scheitert einer, verschwinden die schon angelegten wieder.
 * Verständigt wird erst, wenn alle gespeichert sind.
 */
async function addItems(drafts, notify) {
  const prepared = drafts.map(prepareNew)
  const added = []
  try {
    for (const { calendar, item } of prepared) {
      added.push({ calendar, saved: await store(() => calendar.addItem(item)) })
    }
  } catch (error) {
    const undone = await Promise.allSettled(
      added.map(({ calendar, saved }) => calendar.deleteItem(saved)),
    )
    if (undone.some(({ status }) => status === 'rejected')) {
      throw new DataError('partly-added', error.message)
    }
    throw error
  }
  for (const { saved } of added) notifyAttendees('ADD', saved, null, notify)
  return added.map(({ saved }) => describeItem(saved))
}

async function modifyItem(ref, changes, scope, notify) {
  const calendar = findCalendar(ref.calendarId)
  const { parent, occurrence } = await findItem(calendar, ref, scope)
  if (!cal.acl.userCanModifyItem(parent)) throw new DataError('item-read-only')
  const onlyThis = occurrence && scope === 'this'
  const oldItem = onlyThis ? occurrence : parent
  const newItem = oldItem.clone()
  applyChanges(
    newItem,
    occurrence && !onlyThis ? shiftToSeries(changes, occurrence, parent) : changes,
  )
  // Wie Thunderbird selbst: zählt bei Terminen mit Eingeladenen die Fassung hoch
  const saved = await store(() =>
    calendar.modifyItem(cal.itip.prepareSequence(newItem, oldItem), oldItem),
  )
  notifyAttendees('MODIFY', saved, oldItem, notify)
  // Thunderbird liefert auch für ein einzelnes Vorkommen die ganze Serie zurück
  const result = onlyThis
    ? saved.parentItem.recurrenceInfo.getOccurrenceFor(occurrence.recurrenceId)
    : saved
  if (!occurrence || onlyThis) return describeItem(result)
  // «Rückgängig» stellt genau diese Zeiten wieder her
  const { startMs, endMs, isAllDay } = describeItem(parent)
  return { ...describeItem(result), seriesBefore: { startMs, endMs, isAllDay } }
}

async function deleteItem(ref, scope, notify) {
  const calendar = findCalendar(ref.calendarId, cal.acl.userCanDeleteItemsFromCalendar)
  const { parent, occurrence } = await findItem(calendar, ref, scope)
  remember(parent)
  if (occurrence && scope === 'this') {
    const series = parent.clone()
    series.recurrenceInfo.removeOccurrenceAt(occurrence.recurrenceId)
    const saved = await store(() => calendar.modifyItem(series, parent))
    // Thunderbird erkennt daran, dass nur ein Vorkommen fehlt, und sagt dieses eine ab
    notifyAttendees('MODIFY', saved, parent, notify)
  } else {
    await store(() => calendar.deleteItem(parent))
    notifyAttendees('DELETE', parent, null, notify)
  }
}

/**
 * Die zuletzt gelöschten oder ersetzten Einträge in der Fassung von vorher. «Rückgängig» holt sie
 * mit `restoreItem` zurück, samt allem, was Linus-Kalender nicht kennt.
 */
const removed = new Map()
/** Reicht auch, wenn eine grosse Gruppe verknüpfter Termine auf einmal gelöscht wird */
const REMOVED_MAX = 200
const removedKey = (calendarId, id) => `${calendarId}\n${id}`

function remember(item) {
  const key = removedKey(item.calendar.id, item.id)
  removed.delete(key)
  removed.set(key, item)
  if (removed.size > REMOVED_MAX) removed.delete(removed.keys().next().value)
}

/** Ein Eintrag der anderen Art mit allem, was sich mitnehmen lässt; Eingeladene bleiben zurück */
function converted(old, type) {
  const item = type === 'task' ? new CalTodo() : new CalEvent()
  item.id = cal.getUUID()
  const { title, startMs, endMs, isAllDay, location } = describeItem(old)
  applyChanges(item, { title, startMs, endMs, isAllDay, location }, old.calendar)
  const isFormatted =
    old.getPropertyParameter('DESCRIPTION', 'ALTREP') || old.getProperty('X-ALT-DESC')
  if (isFormatted) setDescription(item, old.descriptionHTML, '')
  else if (old.descriptionText) setDescription(item, '', old.descriptionText)
  setText(item, MAIL_ID, old.getProperty(MAIL_ID))
  setText(item, MAIL_EXCERPT, old.getProperty(MAIL_EXCERPT))
  for (const alarm of old.getAlarms()) item.addAlarm(alarm.clone())
  item.setCategories(old.getCategories())
  item.priority = old.priority
  item.privacy = old.privacy
  if (old.recurrenceInfo) {
    const info = new CalRecurrenceInfo(item)
    for (const entry of old.recurrenceInfo.getRecurrenceItems()) {
      info.appendRecurrenceItem(entry.clone())
    }
    item.recurrenceInfo = info
  }
  return item
}

/**
 * Bringt den Eintrag in einen anderen Kalender, macht aus einer Aufgabe einen Termin oder
 * umgekehrt, und setzt dabei die genannten Felder. Betrifft immer die ganze Serie.
 */
async function moveItem(ref, target, changes, notify) {
  const source = findCalendar(ref.calendarId, cal.acl.userCanDeleteItemsFromCalendar)
  const { parent, occurrence } = await findItem(source, ref, 'all')
  const destination =
    target.calendarId && target.calendarId !== source.id
      ? findCalendar(target.calendarId, cal.acl.userCanAddItemsToCalendar)
      : source
  const isTask = (target.type ?? (parent.isTodo() ? 'task' : 'event')) === 'task'
  if (isTask && destination.getProperty('capabilities.tasks.supported') === false) {
    throw new DataError('invalid-item', 'Dieser Kalender nimmt keine Aufgaben auf')
  }
  const isConverted = isTask !== parent.isTodo()
  if (!isConverted && destination === source) return modifyItem(ref, changes, 'all', notify)

  const item = isConverted ? converted(parent, isTask ? 'task' : 'event') : parent.clone()
  applyChanges(item, occurrence ? shiftToSeries(changes, occurrence, parent) : changes, destination)
  item.calendar = destination
  const saved = await store(() => destination.addItem(item))
  try {
    await store(() => source.deleteItem(parent))
  } catch (error) {
    // Sonst stünde der Eintrag doppelt da
    await destination.deleteItem(saved).catch(() => {})
    throw error
  }
  remember(parent)
  // Eine Aufgabe hat keine Eingeladenen: Für sie ist der Termin abgesagt
  if (isConverted && isTask) notifyAttendees('DELETE', parent, null, notify)
  else notifyAttendees('MODIFY', saved, parent, notify)
  return describeItem(saved)
}

/**
 * Holt die Fassung von vor dem Löschen, Umziehen oder Umwandeln zurück.
 * @param replacement Der Eintrag, der an die Stelle des alten getreten ist; er verschwindet
 */
async function restoreItem(ref, replacement) {
  const key = removedKey(ref.calendarId, ref.id)
  const original = removed.get(key)
  if (!original) throw new DataError('item-not-found')
  const calendar = findCalendar(ref.calendarId, cal.acl.userCanAddItemsToCalendar)
  const current = await calendar.getItem(ref.id)
  const copy = original.clone()
  let saved
  if (current) {
    // Ein Vorkommen wurde gestrichen: Die Serie bekommt ihre alte Fassung zurück
    copy.generation = current.generation
    saved = await store(() => calendar.modifyItem(copy, current))
  } else saved = await store(() => calendar.addItem(copy))
  if (replacement && removedKey(replacement.calendarId, replacement.id) !== key) {
    const other = findCalendar(replacement.calendarId)
    const stale = await other.getItem(replacement.id)
    if (stale) await store(() => other.deleteItem(stale))
  }
  removed.delete(key)
  return describeItem(saved)
}

/** Liest alle eingeschalteten Kalender gleichzeitig; ein Fehler betrifft nur seinen Kalender. */
function readAllCalendars(read, calendarIds = null) {
  const calendars = cal.manager
    .getCalendars()
    .filter((calendar) => !calendar.getProperty('disabled'))
    .filter((calendar) => !calendarIds || calendarIds.includes(calendar.id))
  return Promise.all(
    calendars.map(async (calendar) => {
      const begin = now()
      const result = { calendarId: calendar.id, items: [], durationMs: 0, error: null }
      try {
        result.items = await read(calendar)
      } catch (error) {
        result.error = error?.message ?? String(error)
      }
      result.durationMs = now() - begin
      return result
    }),
  )
}

// ---- Einladungen aus Mails (K5.1) ----
// Gelesen und beantwortet wird mit Thunderbirds eigener Mechanik (cal.itip), wie es Thunderbirds
// Leiste über der Mail tut: kein eigener Leser, kein eigener Versand (V146).

const ANSWERS = { accepted: 'ACCEPTED', tentative: 'TENTATIVE', declined: 'DECLINED' }
const METHODS = { REQUEST: 'request', CANCEL: 'cancel', REPLY: 'reply', PUBLISH: 'publish' }
const NOT_AN_INVITATION = 'Der Text ist keine Einladung.'
const emailOf = (id) => (id ?? '').replace(/^mailto:/i, '')
const describePerson = (who) =>
  who ? { name: who.commonName ?? '', email: emailOf(who.id) } : null

/** Der Eingeladene, der der User ist; `null`, wenn er nicht auf der Liste steht */
function invitedSelf(item) {
  const own = new Set(
    MailServices.accounts.allIdentities
      .map((identity) => identity.email?.toLowerCase())
      .filter(Boolean),
  )
  return item.getAttendees().find((attendee) => own.has(emailOf(attendee.id).toLowerCase())) ?? null
}

/** Setzt eine Eigenschaft, ohne dass der Termin als soeben geändert gilt */
function setQuietly(item, name, value) {
  const [stamp, lastModified] = [item.stampTime, item.lastModifiedTime]
  item.setProperty(name, value)
  item.setProperty('DTSTAMP', stamp)
  item.setProperty('LAST-MODIFIED', lastModified)
}

/**
 * Fragt Thunderbird, was zu dieser Einladung im Kalender steht und was sich tun lässt.
 * Thunderbird beobachtet danach den Kalender; wer fertig ist, ruft `close()`.
 */
function openInvitation(context, messageId, ics) {
  const itipItem = Cc['@mozilla.org/calendar/itip-item;1'].createInstance(Ci.calIItipItem)
  try {
    itipItem.init(ics)
  } catch {
    throw new Error(NOT_AN_INVITATION)
  }
  const [first] = itipItem.getItemList()
  if (!first?.isEvent()) throw new Error(NOT_AN_INVITATION)
  cal.itip.initItemFromMsgData(itipItem, null, context.extension.messageManager.get(messageId))
  // Als wer der User eingeladen ist, steht am Termin: Daran erkennt Thunderbird die Antwort und
  // das Mailkonto, das sie verschickt
  for (const item of itipItem.getItemList()) {
    const self = invitedSelf(item)
    if (self) setQuietly(item, 'X-MOZ-INVITED-ATTENDEE', self.id)
  }
  return new Promise((resolve) => {
    let isFirst = true
    cal.itip.processItipItem(itipItem, (_item, rc, action, found) => {
      // Thunderbird meldet sich bei jeder Änderung des Kalenders wieder; es zählt der Stand jetzt
      if (!isFirst) return
      isFirst = false
      resolve({
        itipItem,
        first,
        rc,
        action: action ?? null,
        found: found ?? [],
        method: METHODS[itipItem.receivedMethod?.toUpperCase()] ?? 'other',
        close: () => cal.itip.cleanupItipItem(itipItem),
      })
    })
  })
}

function invitationState({ first, rc, action, found, method }) {
  if (method === 'other') return 'unsupported'
  if (rc === Ci.calIErrors.CAL_IS_READONLY) return 'noCalendar'
  if (!Components.isSuccessCode(rc)) return 'unsupported'
  if (method === 'cancel') return found.length > 0 ? 'pending' : 'done'
  if (method === 'reply') {
    if (found.length === 0) return 'missing'
    return action ? 'pending' : 'done'
  }
  if (found.length === 0) return 'new'
  if (method === 'publish') return 'answered'
  if (!action) return cal.itip.compare(first, found[0]) < 0 ? 'outdated' : 'answered'
  return action.method === 'REQUEST:NEEDS-ACTION' ? 'open' : 'update'
}

/** Kalender, deren Server die Antwort an den Organisator selbst verschickt */
function selfNotifying(item) {
  return cal.manager
    .getCalendars()
    .filter((calendar) => {
      try {
        return (
          calendar.supportsScheduling && calendar.getSchedulingSupport().canNotify('REPLY', item)
        )
      } catch {
        return false
      }
    })
    .map((calendar) => calendar.id)
}

function describeInvitation(view) {
  const { first, found, method } = view
  const [existing] = found
  const [replier] = method === 'reply' ? first.getAttendees() : []
  return {
    method,
    state: invitationState(view),
    item: describeItem(first),
    organizer: describePerson(first.organizer),
    isInvited: invitedSelf(first) !== null,
    replier: replier
      ? {
          ...describePerson(replier),
          status: ATTENDEE_STATUS[replier.participationStatus] ?? 'pending',
        }
      : null,
    existing: existing
      ? { calendarId: existing.calendar.id, ownStatus: ownStatus(existing, existing.calendar) }
      : null,
    selfNotifying: selfNotifying(first),
  }
}

const ACTION_TIMEOUT_MS = 30_000

/**
 * Führt aus, was Thunderbird zur Einladung anbietet (eintragen, ändern, entfernen), ohne dass
 * Thunderbird dabei selbst etwas verschickt. Liefert den Eintrag danach und davor.
 */
function runAction({ action, found }, partStat = null) {
  // Vorher festhalten: Thunderbird führt die Liste der gefundenen Einträge beim Eintragen nach
  const oldItem = found[0] ?? null
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error('Thunderbird hat die Einladung nicht verarbeitet.')),
      ACTION_TIMEOUT_MS,
    )
    const listener = {
      QueryInterface: ChromeUtils.generateQI(['calIOperationListener']),
      onGetResult() {},
      onOperationComplete(_calendar, status, operation, _id, detail) {
        clearTimeout(timer)
        if (Components.isSuccessCode(status)) {
          resolve({ operation, item: detail, oldItem })
        } else {
          reject(new Error(detail?.message ?? String(detail)))
        }
      },
    }
    action(listener, partStat, { responseMode: Ci.calIItipItem.NONE })
  })
}

/** Setzt die Antwort des Users an einem Termin, der schon im Kalender steht («Antwort ändern») */
async function changeAnswer(item, partStat) {
  const self = cal.itip.getInvitedAttendee(item, item.calendar) ?? invitedSelf(item)
  if (!self) throw new Error('Du stehst nicht auf der Liste der Eingeladenen.')
  const changed = item.clone()
  const attendee = self.clone()
  attendee.participationStatus = partStat
  changed.removeAttendee(self)
  changed.addAttendee(attendee)
  cal.itip.adaptScheduleAgent(changed)
  const modified = await item.calendar.modifyItem(changed, item)
  return { operation: Ci.calIOperationListener.MODIFY, item: modified, oldItem: item }
}

/**
 * Schickt die Antwort an den Organisator, auf Thunderbirds eigenem Weg. Verschickt der Server
 * des Kalenders selbst, gilt sie als gesendet. Liefert `null` oder den Grund, warum es nicht ging.
 */
function sendReply({ operation, item, oldItem }) {
  const self = cal.itip.getInvitedAttendee(item, item.calendar)
  const sender = new CalItipMessageSender(oldItem, self)
  const count = sender.buildOutgoingMessages(operation, item, {
    responseMode: Ci.calIItipItem.AUTO,
  })
  if (count === 0) return 'Thunderbird hat keine Antwort vorbereitet.'
  const transport = cal.itip.getImipTransport(item)
  if (!transport) return 'Für die eingeladene Adresse ist kein Mailkonto eingerichtet.'
  return sender.send(transport) ? null : 'Thunderbird hat die Mail nicht angenommen.'
}

/** Macht rückgängig, was `runAction` oder `changeAnswer` in den Kalender geschrieben hat */
async function undoAction({ operation, item, oldItem }) {
  if (operation === Ci.calIOperationListener.ADD) await item.calendar.deleteItem(item)
  else if (oldItem) await item.calendar.modifyItem(oldItem, item)
}

async function answerInvitation(context, messageId, ics, answer, calendarId) {
  const partStat = ANSWERS[answer]
  if (!partStat) throw new DataError('invalid-item', `Unbekannte Antwort: ${answer}`)
  const view = await openInvitation(context, messageId, ics)
  try {
    if (view.method !== 'request') throw new Error('Das ist keine Einladung.')
    let done
    if (view.action) {
      // Steht der Termin schon in einem Kalender, bleibt er dort (V147)
      if (view.found.length === 0) {
        view.itipItem.targetCalendar = findCalendar(calendarId, cal.acl.userCanAddItemsToCalendar)
      }
      done = await runAction(view, partStat)
    } else if (view.found.length > 0) {
      done = await changeAnswer(view.found[0], partStat)
    } else {
      throw new Error('Thunderbird bietet zu dieser Einladung nichts an.')
    }
    const reason = sendReply(done)
    if (reason === null) return { isSent: true }
    // Ohne Antwort an den Organisator bleibt der Kalender, wie er war (V146)
    await undoAction(done)
    return { isSent: false, reason }
  } finally {
    view.close()
  }
}

/** Absage: Termin entfernen. Antwort eines Eingeladenen: im Termin vermerken. */
async function applyInvitation(context, messageId, ics) {
  const view = await openInvitation(context, messageId, ics)
  try {
    if (!view.action || view.method === 'request' || view.method === 'other') {
      throw new Error('Thunderbird bietet zu dieser Mitteilung nichts an.')
    }
    await runAction(view)
  } finally {
    view.close()
  }
}

/** Trägt den Termin ein, ohne zu antworten: Der User steht nicht unter den Eingeladenen (V147) */
async function saveInvitation(context, messageId, ics, calendarId) {
  const view = await openInvitation(context, messageId, ics)
  try {
    const calendar = findCalendar(calendarId, cal.acl.userCanAddItemsToCalendar)
    // Wie Thunderbirds «Kopie speichern», aber mit der Kennung der Einladung: So findet eine
    // spätere Änderung oder Absage den Termin wieder
    const copy = cal.itip.getPublishLikeItemCopy(view.first, view.first.id)
    copy.calendar = calendar
    cal.alarms.setDefaultValues(copy)
    await store(() => calendar.addItem(copy))
  } finally {
    view.close()
  }
}

const alarmService = () =>
  Cc['@mozilla.org/calendar/alarm-service;1'].getService(Ci.calIAlarmService)

/** Was Thunderbirds eigenes Fenster der Erinnerungen schon als fällig führt */
function alarmsShownByThunderbird() {
  try {
    const monitor = Cc['@mozilla.org/calendar/alarm-monitor;1'].getService(
      Ci.calIAlarmServiceObserver,
    ).wrappedJSObject
    return monitor?.mAlarms ?? []
  } catch {
    return []
  }
}

/** Dasselbe Vorkommen, oder ein Vorkommen der Serie, wenn die ganze Serie gemeint ist */
const isAlarmOf = (item, due) =>
  item.hashId === due.hashId ||
  (item.parentItem === item && item.id === due.id && item.calendar?.id === due.calendar?.id)

this.calendarData = class extends ExtensionCommon.ExtensionAPIPersistent {
  changeListeners = new Set()
  calendarListeners = new Set()
  isObserving = false

  /**
   * Fällige Erinnerungen, wie Thunderbird sie meldet (V139): Kennung → Eintrag, die neueste
   * zuletzt. Kein eigener Zeitgeber und nichts Gespeichertes; die Liste lebt mit Thunderbird.
   */
  reminders = new Map()
  /** Zu jeder fälligen Erinnerung ihr Alarm; Thunderbird verlangt ihn beim Verwerfen */
  reminderAlarms = new Map()
  reminderListeners = new Set()
  isWatchingAlarms = false

  alarmObserver = {
    QueryInterface: ChromeUtils.generateQI(['calIAlarmServiceObserver']),
    onAlarm: (item, alarm) => {
      if (alarm.action !== 'DISPLAY') return
      this.reminders.delete(item.hashId)
      this.reminders.set(item.hashId, item)
      this.reminderAlarms.set(item.hashId, alarm)
      this.remindersChanged()
    },
    onNotification() {},
    onRemoveAlarmsByItem: (item) => this.dropReminders((due) => isAlarmOf(item, due)),
    onRemoveAlarmsByCalendar: (calendar) =>
      this.dropReminders((due) => due.calendar.id === calendar.id),
    onAlarmsLoaded() {},
  }

  dropReminders(isGone) {
    let hasChanged = false
    for (const [key, due] of this.reminders) {
      if (!isGone(due)) continue
      this.reminders.delete(key)
      this.reminderAlarms.delete(key)
      hasChanged = true
    }
    if (hasChanged) this.remindersChanged()
  }

  /** Meldet nur, dass sich die Liste geändert hat; ein schlafendes Hintergrundskript wacht auf */
  async remindersChanged() {
    for (const listener of this.reminderListeners) {
      try {
        if (listener.fire.wakeup) await listener.fire.wakeup()
        listener.fire.async()
      } catch (error) {
        console.error('[Linus-Kalender] Erinnerung nicht gemeldet', error)
      }
    }
  }

  watchAlarms() {
    if (this.isWatchingAlarms) return
    this.isWatchingAlarms = true
    for (const [item, alarm] of alarmsShownByThunderbird()) {
      if (alarm.action !== 'DISPLAY') continue
      this.reminders.set(item.hashId, item)
      this.reminderAlarms.set(item.hashId, alarm)
    }
    alarmService().addObserver(this.alarmObserver)
  }

  PERSISTENT_EVENTS = {
    onReminder: ({ fire }) => {
      const listener = { fire }
      this.reminderListeners.add(listener)
      this.watchAlarms()
      return {
        unregister: () => {
          this.reminderListeners.delete(listener)
        },
        convert(newFire) {
          listener.fire = newFire
        },
      }
    },
  }

  /**
   * Welche Termine eines Kalenders verknüpft sind: Kalender → { Kennung des Termins → Gruppe }.
   * Thunderbird sucht nicht nach Eigenschaften, und alle Termine zu lesen dauert bei 20 000
   * Einträgen über eine Sekunde. Darum wird einmal gelesen und danach nachgeführt, was der
   * Beobachter meldet.
   */
  links = new Map()

  async linksOf(calendar) {
    const known = this.links.get(calendar.id)
    if (known) {
      await known.reading
      return known.found
    }
    const found = new Map()
    const read = async () => {
      const events = calendar.getItems(Ci.calICalendar.ITEM_FILTER_TYPE_EVENT, 0, null, null)
      for await (const chunk of cal.iterate.streamValues(events)) {
        for (const event of chunk) {
          const link = event.getProperty(LINK)
          // Was der Beobachter inzwischen gemeldet hat, ist neuer
          if (link && !found.has(event.id)) found.set(event.id, link)
        }
      }
    }
    const reading = read()
    const entry = { found, reading }
    if (this.isObserving) this.links.set(calendar.id, entry)
    try {
      await reading
    } catch (error) {
      if (this.links.get(calendar.id) === entry) this.links.delete(calendar.id)
      throw error
    }
    return found
  }

  itemChanged(what, item) {
    const link = what === 'deleted' ? null : item.getProperty(LINK)
    this.links.get(item.calendar.id)?.found.set(item.id, link)
    const change = { what, item: describeItem(item) }
    for (const fire of this.changeListeners) fire.async(change)
  }

  calendarChanged(what, calendar) {
    this.links.delete(calendar.id)
    for (const fire of this.calendarListeners) fire.async({ what, calendarId: calendar.id })
  }

  observer = {
    QueryInterface: ChromeUtils.generateQI(['calIObserver']),
    onStartBatch() {},
    onEndBatch() {},
    onLoad: (calendar) => this.calendarChanged('reloaded', calendar),
    onAddItem: (item) => this.itemChanged('added', item),
    onModifyItem: (item) => this.itemChanged('modified', item),
    onDeleteItem: (item) => this.itemChanged('deleted', item),
    onError() {},
    onPropertyChanged: (calendar, name) => {
      if (SHOWN_PROPERTIES.has(name)) this.calendarChanged('modified', calendar)
    },
    onPropertyDeleting() {},
  }

  managerObserver = {
    QueryInterface: ChromeUtils.generateQI(['calICalendarManagerObserver']),
    onCalendarRegistered: (calendar) => this.calendarChanged('added', calendar),
    onCalendarUnregistering: (calendar) => this.calendarChanged('removed', calendar),
    onCalendarDeleting() {},
  }

  /** Beobachtet Thunderbirds Kalender nur, solange jemand zuhört */
  observe(isWanted) {
    if (isWanted === this.isObserving) return
    this.isObserving = isWanted
    if (isWanted) {
      cal.manager.addCalendarObserver(this.observer)
      cal.manager.addObserver(this.managerObserver)
    } else {
      cal.manager.removeCalendarObserver(this.observer)
      cal.manager.removeObserver(this.managerObserver)
      this.links.clear()
    }
  }

  onShutdown(isAppShutdown) {
    if (isAppShutdown) return
    this.observe(false)
    if (this.isWatchingAlarms) alarmService().removeObserver(this.alarmObserver)
  }

  event(context, name, listeners) {
    return new ExtensionCommon.EventManager({
      context,
      name: `calendarData.${name}`,
      register: (fire) => {
        listeners.add(fire)
        this.observe(true)
        return () => {
          listeners.delete(fire)
          this.observe(this.changeListeners.size + this.calendarListeners.size > 0)
        }
      },
    }).api()
  }

  getAPI(context) {
    const functions = {
      listCalendars: async () => cal.manager.getCalendars().map(describeCalendar),

      /**
       * Termine und Aufgaben mit Datum im Zeitraum; Serien als einzelne Vorkommen.
       * Ohne `calendarIds` aus allen eingeschalteten Kalendern.
       */
      getItems: (startMs, endMs, calendarIds) => {
        const filter =
          Ci.calICalendar.ITEM_FILTER_ALL_ITEMS | Ci.calICalendar.ITEM_FILTER_CLASS_OCCURRENCES
        const [start, end] = [toDateTime(startMs), toDateTime(endMs)]
        // Thunderbird zählt offene Aufgaben ohne Beginn zu jedem Zeitraum (RFC 5545, 3.6.2)
        const isInRange = (raw) => {
          const item = spanOf(raw)
          return (
            item.startMs !== null &&
            item.startMs < endMs &&
            (item.endMs > startMs || (item.endMs === item.startMs && item.startMs >= startMs))
          )
        }
        return readAllCalendars(
          (calendar) => readItems(calendar, filter, start, end, isInRange),
          calendarIds,
        )
      },

      /** Aufgaben ohne Rücksicht auf ihr Datum, auch die ungeplanten; Serien als ein Eintrag */
      getTasks: (filter) => {
        const completed =
          filter === 'open'
            ? Ci.calICalendar.ITEM_FILTER_COMPLETED_NO
            : Ci.calICalendar.ITEM_FILTER_COMPLETED_ALL
        return readAllCalendars((calendar) =>
          readItems(calendar, Ci.calICalendar.ITEM_FILTER_TYPE_TODO | completed, null, null),
        )
      },

      /** Seit `sinceMs` abgehakte Aufgaben, gleich wann sie fällig waren (Bereich Heute) */
      getDoneTasks: (sinceMs) => {
        const filter =
          Ci.calICalendar.ITEM_FILTER_TYPE_TODO | Ci.calICalendar.ITEM_FILTER_COMPLETED_YES
        const isDoneSince = (task) =>
          Boolean(task.completedDate) &&
          cal.dtz.dateTimeToJsDate(task.completedDate).getTime() >= sinceMs
        return readAllCalendars((calendar) => readItems(calendar, filter, null, null, isDoneSince))
      },

      /**
       * Alle Aufgaben, offene und erledigte, gleich wann sie fällig sind; eine Serie als eine
       * Zeile mit ihrem nächsten offenen Vorkommen (Tab «Linus-Aufgaben»)
       */
      getTaskRows: () => {
        const filter =
          Ci.calICalendar.ITEM_FILTER_TYPE_TODO | Ci.calICalendar.ITEM_FILTER_COMPLETED_ALL
        return readAllCalendars(async (calendar) => {
          const rows = []
          for await (const chunk of cal.iterate.streamValues(
            calendar.getItems(filter, 0, null, null),
          )) {
            rows.push(...chunk.map((task) => describeItem(seriesRow(task))))
          }
          return rows
        })
      },

      /** Die Termine einer Gruppe, gleich wann sie sind; eine Serie als ein Eintrag */
      getLinked: (linkId) =>
        readAllCalendars(async (calendar) => {
          const links = await this.linksOf(calendar)
          const ids = [...links].filter(([, link]) => link === linkId).map(([id]) => id)
          const events = await Promise.all(ids.map((id) => calendar.getItem(id)))
          return events.filter(Boolean).map(describeItem)
        }),

      addItem,
      addItems,
      modifyItem,
      deleteItem,
      moveItem,
      restoreItem,

      /** Die Einladung einer Mail (ihr Kalendertext) und was der Kalender dazu sagt */
      readInvitation: async (messageId, ics) => {
        const view = await openInvitation(context, messageId, ics)
        try {
          return describeInvitation(view)
        } finally {
          view.close()
        }
      },
      answerInvitation: (...args) => answerInvitation(context, ...args),
      applyInvitation: (...args) => applyInvitation(context, ...args),
      saveInvitation: (...args) => saveInvitation(context, ...args),

      /**
       * Gibt es ein Mailkonto, das senden kann, mit Absenderadresse (V142)? Massgebend ist das
       * Standardkonto: Ohne es öffnet Thunderbird kein Fenster für eine Weiterleitung und meldet
       * auch nichts.
       */
      hasSender: async () => Boolean(MailServices.accounts.defaultAccount?.defaultIdentity?.email),

      /**
       * Wählt die Mail in ihrem Ordner, wie ein Klick in der Nachrichtenliste: Thunderbird wechselt
       * in den Tab mit den Ordnern, öffnet den Ordner und zeigt die Mail daneben. Von mehreren
       * Fundorten gilt der erste, der nicht im Papierkorb, bei den unerwünschten Mails oder in
       * einer gespeicherten Suche liegt. `false`: keine der Mails gibt es mehr, oder es ist kein
       * Hauptfenster offen.
       */
      showMailInFolder: async (messageIds) => {
        const headers = messageIds
          .map((messageId) => context.extension.messageManager.get(messageId))
          .filter((header) => header?.folder)
        const aside =
          Ci.nsMsgFolderFlags.Trash | Ci.nsMsgFolderFlags.Junk | Ci.nsMsgFolderFlags.Virtual
        const header = headers.find((each) => !(each.folder.flags & aside)) ?? headers[0]
        const window = Services.wm.getMostRecentWindow('mail:3pane')
        if (!header || !window) return false
        window.MsgDisplayMessageInFolderTab(header)
        window.focus()
        return true
      },

      /** Die fälligen Erinnerungen, die neueste zuoberst */
      getReminders: async () => {
        this.watchAlarms()
        return [...this.reminders.values()].reverse().map(describeItem)
      },

      lookUpItem,

      /** Verwirft die Erinnerung, wie es das Kreuz in Thunderbirds eigenem Fenster tut */
      dismissReminder: async ({ calendarId, id, recurrenceId }) => {
        this.watchAlarms()
        const due = [...this.reminders.values()].find(
          (item) =>
            item.calendar.id === calendarId &&
            item.id === id &&
            toRecurrenceId(item.recurrenceId) === (recurrenceId ?? null),
        )
        // Schon weg: Der Eintrag wurde inzwischen geändert, oder Thunderbird hat sie verworfen
        if (due) await alarmService().dismissAlarm(due, this.reminderAlarms.get(due.hashId))
      },
    }
    // Ohne das meldet Thunderbird dem Add-in nur «An unexpected error occurred»
    const withMessage = ([name, run]) => [
      name,
      async (...args) => {
        try {
          return await run(...args)
        } catch (error) {
          throw new ExtensionUtils.ExtensionError(error?.message ?? String(error))
        }
      },
    ]

    return {
      calendarData: {
        ...Object.fromEntries(Object.entries(functions).map(withMessage)),
        onChange: this.event(context, 'onChange', this.changeListeners),
        onCalendarChange: this.event(context, 'onCalendarChange', this.calendarListeners),
        onReminder: new ExtensionCommon.EventManager({
          context,
          module: 'calendarData',
          event: 'onReminder',
          extensionApi: this,
        }).api(),
      },
    }
  }
}
