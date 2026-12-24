// Experiment calendarData: liest und schreibt die Kalender von Thunderbird und meldet Änderungen.
// Läuft im Innern von Thunderbird mit vollen Rechten. Es reicht nur Daten durch und entscheidet
// nichts; die Form der Objekte steht in src/core/calendar/types.ts.
//
// Geschrieben wird direkt in den Kalender. Mitteilungen an Eingeladene gehen nur hinaus, wenn
// der Aufruf es verlangt, und dann auf dem Weg von Thunderbirds eigenem Kalender
// (`notifyAttendees`).
/* global ExtensionCommon, ExtensionUtils, ChromeUtils, Services, Ci */

var { cal } = ChromeUtils.importESModule('resource:///modules/calendar/calUtils.sys.mjs')
var { MailServices } = ChromeUtils.importESModule('resource:///modules/MailServices.sys.mjs')
var { CalEvent } = ChromeUtils.importESModule('resource:///modules/CalEvent.sys.mjs')
var { CalTodo } = ChromeUtils.importESModule('resource:///modules/CalTodo.sys.mjs')
var { CalAlarm } = ChromeUtils.importESModule('resource:///modules/CalAlarm.sys.mjs')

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

function describeItem(item) {
  const isTask = item.isTodo()
  const start = isTask ? item.entryDate : item.startDate
  const end = isTask ? item.dueDate : item.endDate
  const first = start ?? end
  const startMs = toMs(first)
  const endMs = toMs(end ?? start)
  const { calendar } = item
  return {
    id: item.id,
    calendarId: calendar.id,
    type: isTask ? 'task' : 'event',
    title: item.title ?? '',
    startMs,
    endMs,
    isAllDay: Boolean(first?.isDate),
    timezone: first?.timezone.tzid ?? null,
    isCompleted: isTask && item.isCompleted,
    percentComplete: isTask ? item.percentComplete : 0,
    recurrenceId: toRecurrenceId(item.recurrenceId),
    isSeries: Boolean(item.parentItem.recurrenceInfo),
    location: item.getProperty('LOCATION') ?? '',
    descriptionText: item.descriptionText ?? '',
    descriptionHtml: item.descriptionHTML ?? '',
    reminders: describeReminders(item, startMs, endMs),
    attendees: describeAttendees(item),
    isInvitation: cal.itip.isInvitation(item),
    isOrganizer: isOrganizer(item),
    lastModifiedMs: toMs(item.lastModifiedTime),
    isReadOnly: !cal.acl.isCalendarWritable(calendar) || !cal.acl.userCanModifyItem(item),
  }
}

async function readItems(calendar, filter, start, end) {
  const items = []
  for await (const chunk of cal.iterate.streamValues(calendar.getItems(filter, 0, start, end))) {
    items.push(...chunk)
  }
  return items.map(describeItem)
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
    item.startDate = start
    item.endDate = end
  } else if (!oldStart && oldEnd && startMs === endMs) {
    // Eine Aufgabe mit nur einem Fälligkeitsdatum bekommt keinen Beginn dazu
    item.dueDate = end
  } else {
    item.entryDate = start
    item.dueDate = end
  }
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
  'reminders',
  'isCompleted',
  'percentComplete',
])

/** Setzt nur die genannten Felder; alles andere am Eintrag bleibt, wie es ist. */
function applyChanges(item, changes) {
  const unknown = Object.keys(changes).filter((name) => !CHANGEABLE.has(name))
  if (unknown.length > 0) throw new DataError('invalid-item', `Unbekannt: ${unknown.join(', ')}`)
  if ('title' in changes) item.title = changes.title
  if ('location' in changes) {
    if (changes.location) item.setProperty('LOCATION', changes.location)
    else item.deleteProperty('LOCATION')
  }
  // Die formatierte Fassung schreibt ihre Textfassung selbst mit
  if ('descriptionHtml' in changes) item.descriptionHTML = changes.descriptionHtml
  else if ('descriptionText' in changes) item.descriptionText = changes.descriptionText
  if ('reminders' in changes) applyReminders(item, changes.reminders)
  if (item.isTodo()) {
    if ('isCompleted' in changes) item.isCompleted = changes.isCompleted
    if ('percentComplete' in changes) item.percentComplete = changes.percentComplete
  }
  applyTimes(item, changes)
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
  const date = cal.createDateTime(recurrenceId)
  const after = date.clone()
  if (date.isDate) after.day += 1
  else after.second += 1
  const info = parent.recurrenceInfo
  if (!info.getExceptionFor(date) && info.getOccurrenceDates(date, after, 1).length === 0) {
    throw new DataError('item-not-found', 'Dieses Vorkommen gibt es in der Serie nicht')
  }
  return { parent, occurrence: info.getOccurrenceFor(date) }
}

/** Für «alle Vorkommen»: der Schritt, um den das Vorkommen wandert, gilt für die ganze Serie */
function shiftToSeries(changes, occurrence, parent) {
  const [from, to] = [describeItem(occurrence), describeItem(parent)]
  const shifted = { ...changes }
  if (typeof changes.startMs === 'number')
    shifted.startMs = to.startMs + changes.startMs - from.startMs
  if (typeof changes.endMs === 'number') shifted.endMs = to.endMs + changes.endMs - from.endMs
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

async function addItem({ calendarId, type, ...fields }, notify) {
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
  applyChanges(item, fields)
  const saved = await store(() => calendar.addItem(item))
  notifyAttendees('ADD', saved, null, notify)
  return describeItem(saved)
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
  return describeItem(result)
}

async function deleteItem(ref, scope, notify) {
  const calendar = findCalendar(ref.calendarId, cal.acl.userCanDeleteItemsFromCalendar)
  const { parent, occurrence } = await findItem(calendar, ref, scope)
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

this.calendarData = class extends ExtensionCommon.ExtensionAPI {
  changeListeners = new Set()
  calendarListeners = new Set()
  isObserving = false

  itemChanged(what, item) {
    const change = { what, item: describeItem(item) }
    for (const fire of this.changeListeners) fire.async(change)
  }

  calendarChanged(what, calendar) {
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
    }
  }

  onShutdown(isAppShutdown) {
    if (!isAppShutdown) this.observe(false)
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
        const isInRange = (item) =>
          item.startMs !== null &&
          item.startMs < endMs &&
          (item.endMs > startMs || (item.endMs === item.startMs && item.startMs >= startMs))
        return readAllCalendars(
          async (calendar) => (await readItems(calendar, filter, start, end)).filter(isInRange),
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

      addItem,
      modifyItem,
      deleteItem,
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
      },
    }
  }
}
