// Experiment calendarData: liest die Kalender von Thunderbird und meldet Änderungen.
// Läuft im Innern von Thunderbird mit vollen Rechten. Es reicht nur Daten durch und entscheidet
// nichts; die Form der Objekte steht in src/core/calendar/types.ts.
/* global ExtensionCommon, ExtensionUtils, ChromeUtils, Ci */

var { cal } = ChromeUtils.importESModule('resource:///modules/calendar/calUtils.sys.mjs')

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
    attendees: item.getAttendees().map((attendee) => ({
      name: attendee.commonName ?? '',
      email: (attendee.id ?? '').replace(/^mailto:/i, ''),
      status: ATTENDEE_STATUS[attendee.participationStatus] ?? 'pending',
    })),
    isInvitation: cal.itip.isInvitation(item),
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

/** Liest alle eingeschalteten Kalender gleichzeitig; ein Fehler betrifft nur seinen Kalender. */
function readAllCalendars(read) {
  const calendars = cal.manager
    .getCalendars()
    .filter((calendar) => !calendar.getProperty('disabled'))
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

      /** Termine und Aufgaben mit Datum im Zeitraum; Serien als einzelne Vorkommen */
      getItems: (startMs, endMs) => {
        const filter =
          Ci.calICalendar.ITEM_FILTER_ALL_ITEMS | Ci.calICalendar.ITEM_FILTER_CLASS_OCCURRENCES
        const [start, end] = [toDateTime(startMs), toDateTime(endMs)]
        // Thunderbird zählt offene Aufgaben ohne Beginn zu jedem Zeitraum (RFC 5545, 3.6.2)
        const isInRange = (item) =>
          item.startMs !== null &&
          item.startMs < endMs &&
          (item.endMs > startMs || (item.endMs === item.startMs && item.startMs >= startMs))
        return readAllCalendars(async (calendar) =>
          (await readItems(calendar, filter, start, end)).filter(isInRange),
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
