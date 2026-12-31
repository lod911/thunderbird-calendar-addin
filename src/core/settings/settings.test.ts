import { describe, expect, it } from 'vitest'
import {
  AREAS,
  DEFAULT_SETTINGS,
  firstView,
  parseSettings,
  TOAST_SECONDS,
  TODAY_OPACITIES,
  todayInk,
} from './settings'

describe('Einstellungen', () => {
  it('führt die Bereiche in der Reihenfolge Planen, Zeit finden, Heute', () => {
    expect(AREAS).toEqual(['plan', 'findTime', 'today'])
  })

  it('startet ohne gespeicherte Werte im Bereich Planen mit der Ansicht Woche', () => {
    expect(parseSettings(undefined)).toMatchObject({ startArea: 'plan', startView: 'week' })
    expect(parseSettings(undefined)).toEqual(DEFAULT_SETTINGS)
  })

  it('erinnert ohne gespeicherten Wert 30 Minuten vorher (V141)', () => {
    expect(DEFAULT_SETTINGS.defaultReminder).toBe(30)
    expect(parseSettings({}).defaultReminder).toBe(30)
    expect(parseSettings({ defaultReminder: 'bald' }).defaultReminder).toBe(30)
  })

  it('behält ein gewähltes «Keine» und einen gewählten Vorlauf (V141)', () => {
    expect(parseSettings({ defaultReminder: null }).defaultReminder).toBeNull()
    expect(parseSettings({ defaultReminder: 15 }).defaultReminder).toBe(15)
    expect(parseSettings({ defaultReminder: 0 }).defaultReminder).toBe(0)
  })

  it('übernimmt Startbereich und Startansicht getrennt', () => {
    expect(parseSettings({ startArea: 'today' })).toMatchObject({
      startArea: 'today',
      startView: 'week',
    })
    expect(parseSettings({ startView: 'month' })).toMatchObject({
      startArea: 'plan',
      startView: 'month',
    })
  })

  it('ersetzt unbekannte Werte durch den Standard', () => {
    expect(parseSettings({ startArea: 'mail', startView: 7 })).toEqual(DEFAULT_SETTINGS)
    expect(parseSettings('kaputt')).toEqual(DEFAULT_SETTINGS)
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS)
  })

  it('zeigt die Seitenleiste mit zwei Monaten, solange nichts anderes gewählt ist', () => {
    expect(DEFAULT_SETTINGS).toMatchObject({ sidebarShown: true, miniMonths: 2 })
    expect(parseSettings({ sidebarShown: false, miniMonths: 4 })).toMatchObject({
      sidebarShown: false,
      miniMonths: 4,
    })
  })

  it('führt Thunderbirds alten Aufgaben-Tab in den Bereich Planen, solange nichts anderes gewählt ist (K12.7)', () => {
    expect(parseSettings({}).oldTasksTab).toBe('plan')
    expect(parseSettings({ oldTasksTab: 'tasks' }).oldTasksTab).toBe('tasks')
    expect(parseSettings({ oldTasksTab: 'heute' }).oldTasksTab).toBe('plan')
  })

  it('hält die Zahl der Monate zwischen eins und vier', () => {
    expect(parseSettings({ miniMonths: 0 }).miniMonths).toBe(1)
    expect(parseSettings({ miniMonths: 9 }).miniMonths).toBe(4)
    expect(parseSettings({ miniMonths: 'drei' }).miniMonths).toBe(2)
    expect(parseSettings({ sidebarShown: 'nein' }).sidebarShown).toBe(true)
  })

  it('lässt neue Termine ganztägig und neue Aufgaben um 08:00 beginnen', () => {
    expect(DEFAULT_SETTINGS).toMatchObject({ newEventStart: 'allDay', newTaskStart: 480 })
    expect(parseSettings({ newEventStart: 540, newTaskStart: 'allDay' })).toMatchObject({
      newEventStart: 540,
      newTaskStart: 'allDay',
    })
    expect(parseSettings({ newEventStart: 'mittags', newTaskStart: 5000 })).toMatchObject({
      newEventStart: 'allDay',
      newTaskStart: 480,
    })
  })

  it('weiss, ob die Haken der Kalender schon einmal aus Thunderbird übernommen wurden', () => {
    expect(DEFAULT_SETTINGS.calendarsInherited).toBe(false)
    expect(parseSettings({ calendarsInherited: true }).calendarsInherited).toBe(true)
    expect(parseSettings({ calendarsInherited: 'ja' }).calendarsInherited).toBe(false)
  })

  it('sucht freie Zeit von 08:00 bis 17:00, solange nichts anderes gewählt ist', () => {
    expect(DEFAULT_SETTINGS).toMatchObject({ findTimeFrom: 480, findTimeTo: 1020 })
    expect(parseSettings({ findTimeFrom: 420, findTimeTo: 1140 })).toMatchObject({
      findTimeFrom: 420,
      findTimeTo: 1140,
    })
  })

  it('schreibt das Datum der Tabelle als «Mo. 28. Dezember 2027», solange nichts anderes gewählt ist (V156)', () => {
    expect(parseSettings({}).findTimeDateFormat).toBe('shortMonth')
    expect(parseSettings({ findTimeDateFormat: 'numeric' }).findTimeDateFormat).toBe('numeric')
    expect(parseSettings({ findTimeDateFormat: 'amerikanisch' }).findTimeDateFormat).toBe(
      'shortMonth',
    )
  })

  it('kennt Startansicht, «Nur Startzeit» und Ausgabe von «Zeit finden»; Unbekanntes fällt auf die Vorgabe (K13.3)', () => {
    const preset = { findTimeView: 'week', findTimeStartOnly: 'month', findTimeOutput: 'table' }
    expect(parseSettings({})).toMatchObject(preset)
    const chosen = { findTimeView: 'month', findTimeStartOnly: 'always', findTimeOutput: 'list' }
    expect(parseSettings(chosen)).toMatchObject(chosen)
    expect(
      parseSettings({ findTimeView: 'dayColumns', findTimeStartOnly: true, findTimeOutput: 7 }),
    ).toMatchObject(preset)
  })

  it('übergeht den gespeicherten Wert der früheren Einstellung für Strg+Mausrad (K17.6)', () => {
    expect(parseSettings({ findTimeCtrlWheel: false })).toEqual(DEFAULT_SETTINGS)
    expect(parseSettings({ findTimeCtrlWheel: false, findTimeView: 'day' })).toEqual({
      ...DEFAULT_SETTINGS,
      findTimeView: 'day',
    })
  })

  it('zeigt Monatsname und Kalenderwoche, auch nach dem Update von 1.10.0; nur ein ausdrückliches Nein schaltet sie aus (K15.1)', () => {
    const on = { dayMonthName: true, miniWeekNumbers: true }
    const off = { dayMonthName: false, miniWeekNumbers: false }
    expect(DEFAULT_SETTINGS).toMatchObject(on)
    expect(parseSettings({ completedShown: true, miniMonths: 3 })).toMatchObject(on)
    expect(parseSettings({ dayMonthName: 'nein', miniWeekNumbers: 0 })).toMatchObject(on)
    expect(parseSettings(off)).toMatchObject(off)
  })

  it('verwirft ein Fenster für freie Zeit, das nicht aufgeht', () => {
    expect(parseSettings({ findTimeFrom: 1020, findTimeTo: 480 })).toMatchObject({
      findTimeFrom: 480,
      findTimeTo: 1020,
    })
    expect(parseSettings({ findTimeFrom: 'früh', findTimeTo: 9000 })).toMatchObject({
      findTimeFrom: 480,
      findTimeTo: 1020,
    })
  })

  it('merkt sich ausgeblendete Kalender und den Kalender für neue Einträge', () => {
    expect(DEFAULT_SETTINGS).toMatchObject({ hiddenCalendarIds: [], defaultCalendarId: null })
    expect(
      parseSettings({ hiddenCalendarIds: ['privat', 7, 'verein'], defaultCalendarId: 'arbeit' }),
    ).toMatchObject({ hiddenCalendarIds: ['privat', 'verein'], defaultCalendarId: 'arbeit' })
    expect(parseSettings({ hiddenCalendarIds: 'alle', defaultCalendarId: 3 })).toMatchObject({
      hiddenCalendarIds: [],
      defaultCalendarId: null,
    })
  })

  it('merkt sich je Kalender, was von einer Mail gespeichert wird (V72)', () => {
    expect(DEFAULT_SETTINGS.excerptLevels).toEqual({})
    expect(
      parseSettings({ excerptLevels: { cloud: 'headers', work: 'link', home: 'full' } })
        .excerptLevels,
    ).toEqual({ cloud: 'headers', work: 'link', home: 'full' })
  })

  it('ersetzt Thunderbirds Kalender, solange der User das Alte nicht wieder einblendet (V182)', () => {
    expect(DEFAULT_SETTINGS.showOld).toBe(false)
    expect(parseSettings({ showOld: true }).showOld).toBe(true)
    expect(parseSettings({ showOld: 'ja' }).showOld).toBe(false)
  })

  it('übernimmt auch nach dem Update: Der Schalter früherer Versionen war nie eine Wahl des Users', () => {
    // Bis 0.6.0 stand hier «takeover: false», ohne dass es eine Zeile dafür gab
    expect(parseSettings({ takeover: false }).showOld).toBe(false)
    expect(parseSettings({ takeover: false })).not.toHaveProperty('takeover')
  })

  it('merkt sich, dass der Hinweis zur Übernahme gelesen ist', () => {
    expect(DEFAULT_SETTINGS.takeoverNoticed).toBe(false)
    expect(parseSettings({ takeoverNoticed: true }).takeoverNoticed).toBe(true)
    expect(parseSettings({ takeoverNoticed: 1 }).takeoverNoticed).toBe(false)
  })

  it('kann mit der zuletzt geöffneten Ansicht starten und merkt sich diese', () => {
    expect(DEFAULT_SETTINGS.lastView).toBe('week')
    expect(parseSettings({ startView: 'last', lastView: 'month' })).toMatchObject({
      startView: 'last',
      lastView: 'month',
    })
    expect(parseSettings({ lastView: 'last' }).lastView).toBe('week')
    expect(firstView(parseSettings({ startView: 'last', lastView: 'dayColumns' }))).toBe(
      'dayColumns',
    )
    expect(firstView(parseSettings({ startView: 'month', lastView: 'dayColumns' }))).toBe('month')
  })

  it('tönt den heutigen Tag mit 40 %, solange keine andere Deckkraft gewählt ist (K9.2)', () => {
    expect(DEFAULT_SETTINGS.todayOpacity).toBe(40)
    expect(parseSettings({ todayOpacity: 80 }).todayOpacity).toBe(80)
    expect(parseSettings({ todayOpacity: 45 }).todayOpacity).toBe(40)
    expect(parseSettings({ todayOpacity: '80' }).todayOpacity).toBe(40)
    expect(TODAY_OPACITIES).toEqual([10, 20, 30, 40, 50, 60, 70, 80, 90, 100])
  })

  it('wählt die Schrift auf einer kräftigen Tagesfarbe nach deren Helligkeit (K9.2)', () => {
    expect(todayInk('#000080', 80)).toBe('light')
    expect(todayInk('#ffe08a', 80)).toBe('dark')
    expect(todayInk('#ff0000', 100)).toBe('light')
    // Eine Tönung lässt die Schrift des Schemas lesbar
    expect(todayInk('#000080', 50)).toBeNull()
    expect(todayInk(null, 100)).toBeNull()
  })

  it('zeigt eine Meldung fünf Sekunden, solange nichts anderes gewählt ist', () => {
    expect(DEFAULT_SETTINGS.toastSeconds).toBe(5)
    expect(parseSettings({ toastSeconds: 10 }).toastSeconds).toBe(10)
    expect(parseSettings({ toastSeconds: 4 }).toastSeconds).toBe(5)
    expect(parseSettings({ toastSeconds: '7' }).toastSeconds).toBe(5)
    expect(TOAST_SECONDS).toContain(7)
  })

  it('färbt die Meldung «noch nicht gespeichert» nur mit einer gültigen eigenen Farbe (K17.4)', () => {
    expect(DEFAULT_SETTINGS.keptToastColor).toBeNull()
    expect(parseSettings({ keptToastColor: '#1F6FEB' }).keptToastColor).toBe('#1f6feb')
    for (const invalid of [undefined, null, '', 'gelb', '#fff', '#12345g', 7]) {
      expect(parseSettings({ keptToastColor: invalid }).keptToastColor).toBeNull()
    }
  })

  it('hinterlegt den heutigen Tag nur mit einer gültigen eigenen Farbe', () => {
    expect(DEFAULT_SETTINGS.todayColor).toBeNull()
    expect(parseSettings({ todayColor: '#FFE08A' }).todayColor).toBe('#ffe08a')
    expect(parseSettings({ todayColor: 'gelb' }).todayColor).toBeNull()
    expect(parseSettings({ todayColor: '#fff' }).todayColor).toBeNull()
  })

  it('fragt für Ortsvorschläge keine Dienste im Netz, solange es nicht eingeschaltet ist (K10.4)', () => {
    expect(DEFAULT_SETTINGS.placesOnline).toBe(false)
    expect(parseSettings({ placesOnline: true }).placesOnline).toBe(true)
    expect(parseSettings({ placesOnline: 'ja' }).placesOnline).toBe(false)
  })

  it('blendet erledigte Aufgaben in den Ansichten aus, solange nichts anderes gewählt ist', () => {
    expect(DEFAULT_SETTINGS).toMatchObject({
      completedShown: false,
      tasksInViews: true,
      taskListShown: true,
    })
    expect(
      parseSettings({ completedShown: true, tasksInViews: false, taskListShown: false }),
    ).toMatchObject({ completedShown: true, tasksInViews: false, taskListShown: false })
    expect(parseSettings({ completedShown: 1, tasksInViews: 0, taskListShown: 'nein' })).toEqual(
      DEFAULT_SETTINGS,
    )
  })

  it('stellt heute in Woche und Tagesspalten in die Mitte, solange nichts anderes gewählt ist', () => {
    expect(DEFAULT_SETTINGS).toMatchObject({ weekShows: 'center', dayColumnsShows: 'center' })
    expect(parseSettings({ weekShows: 'monday', dayColumnsShows: 'left' })).toMatchObject({
      weekShows: 'monday',
      dayColumnsShows: 'left',
    })
    expect(parseSettings({ weekShows: 'rechts', dayColumnsShows: 3 })).toEqual(DEFAULT_SETTINGS)
  })

  it('übergeht unbekannte Stufen: Dort wird wieder gefragt', () => {
    expect(parseSettings({ excerptLevels: { cloud: 'alles', work: 3 } }).excerptLevels).toEqual({})
    expect(parseSettings({ excerptLevels: ['full'] }).excerptLevels).toEqual({})
    expect(parseSettings({ excerptLevels: 'full' }).excerptLevels).toEqual({})
  })
})
