// Experiment oldCalendar: ersetzt Thunderbirds eigenen Kalender und gibt ihn spurlos zurück.
// Läuft im Innern von Thunderbird mit vollen Rechten und tut so wenig wie möglich: Es fängt ab,
// was den alten Kalender öffnen will, und meldet es als Wunsch; wohin der Wunsch führt,
// entscheidet das Add-in. Ausgeblendet wird nur über ein Stylesheet, entfernt wird nichts.
//
// Jede Stelle im Innern von Thunderbird, an der die Übernahme hängt, steht in `selfCheck`.
// Fehlt eine, bleibt die Übernahme aus. Nicht geprüft sind Stellen, ohne die nur ein Umweg
// wegfällt: `modifyEventWithDialog` (fehlt es, fängt `openEventDialog` denselben Wunsch ab) und
// die Menüzeilen in `HIDDEN_ROWS`. Alles geht zurück: mit `release`, beim Abschalten des
// Add-ins und, weil nichts im Profil steht, auch nach einem Absturz.
/* global ExtensionCommon, ExtensionUtils, ChromeUtils, Services, Cc */

{
  const { cal } = ChromeUtils.importESModule('resource:///modules/calendar/calUtils.sys.mjs')
  const { ExtensionSupport } = ChromeUtils.importESModule(
    'resource:///modules/ExtensionSupport.sys.mjs',
  )
  const { setTimeout } = ChromeUtils.importESModule('resource://gre/modules/Timer.sys.mjs')

  const LISTENER_ID = 'calendar-addin@lod911/old-calendar'
  const MAIN_WINDOW = 'chrome://messenger/content/messenger.xhtml'
  /** Das Fenster einer einzelnen Mail kennt «Umwandeln in» und Thunderbirds Dialog ebenfalls */
  const MESSAGE_WINDOW = 'chrome://messenger/content/messageWindow.xhtml'
  const OLD_TABS = ['calendar', 'tasks']
  /** Was nur den alten Kalender zeigt und sich nicht umleiten lässt; jede Stelle wird geprüft */
  const HIDDEN = [
    '#calendarButton',
    '#tasksButton',
    '#spacesPopupButtonCalendar',
    '#spacesPopupButtonTasks',
    '#today-pane-panel',
    '#today-splitter',
    '#calendar-status-todaypane-button',
  ]
  /**
   * Menüzeilen, die nur mit dem alten Tab Sinn haben: Sie wirken auf dessen Auswahl. Fehlt eine,
   * gibt es nichts auszublenden; an ihnen hängt die Übernahme nicht.
   */
  const HIDDEN_ROWS = [
    '#calTodayPaneMenu',
    '#appmenu_calShowTodayPane-2',
    '#calDeleteSelectedCalendar',
    '#calBeforeTaskActions',
    '#calTaskActionsMarkCompletedMenuitem',
    '#calTaskActionsProgressMenuitem',
    '#calTaskActionsPriorityMenuitem',
    '#calTaskActionsPostponeMenuitem',
    '#calBeforeUnifinderSection',
    '#calShowUnifinder',
  ]
  const SHEET = `data:text/css;charset=utf-8,${encodeURIComponent(
    `${[...HIDDEN, ...HIDDEN_ROWS].join(',')}{display:none !important}`,
  )}`
  /** Thunderbirds Erinnerungsdialog und seine Einladungsleiste in der Mail */
  const PREFS = ['calendar.alarms.show', 'calendar.itip.showImipBar']
  const ALARM_SERVICE = '@mozilla.org/calendar/alarm-service;1'

  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const tabmailOf = (window) => window.document.getElementById('tabmail')
  const isReady = (window) =>
    window?.document.readyState === 'complete' && Boolean(tabmailOf(window)?.tabModes?.calendar)

  /** Ein fertig geladenes Hauptfenster; kurz nach dem Start von Thunderbird braucht es Geduld */
  async function mainWindow() {
    for (let round = 0; round < 300; round += 1) {
      const window = Services.wm.getMostRecentWindow('mail:3pane')
      if (isReady(window)) return window
      await pause(100)
    }
    return Services.wm.getMostRecentWindow('mail:3pane')
  }

  /**
   * Thunderbirds eigene Fenster zum Einrichten (V177): neuer Kalender, Eigenschaften, Rückfrage
   * vor dem Entfernen. Es sind dieselben Aufrufe wie hinter Thunderbirds Menüzeilen; angelegt,
   * geändert und entfernt wird nur dort.
   */
  function openSetup(window, kind, calendarId) {
    if (kind === 'new') {
      cal.window.openCalendarWizard(window)
      return
    }
    const calendar = cal.manager.getCalendarById(calendarId)
    if (!calendar) throw new Error('calendar-not-found')
    if (kind === 'properties') {
      cal.window.openCalendarProperties(window, { calendar })
    } else if (kind === 'remove') {
      if (typeof window.promptDeleteCalendar !== 'function') {
        throw new Error('promptDeleteCalendar fehlt')
      }
      // Die Rückfrage hält ihren Aufrufer an, bis sie beantwortet ist: Die Seite wartet nicht
      window.setTimeout(() => window.promptDeleteCalendar(calendar), 0)
    } else {
      throw new Error(`Unbekannt: ${kind}`)
    }
  }

  function checksOf(window) {
    const tabmail = window ? tabmailOf(window) : null
    const isBool = (name) => Services.prefs.getPrefType(name) === Services.prefs.PREF_BOOL
    return [
      ['tabmail.openTab', typeof tabmail?.openTab === 'function'],
      ...OLD_TABS.map((mode) => [`tab:${mode}`, Boolean(tabmail?.tabModes?.[mode])]),
      ['openEventDialog', typeof window?.openEventDialog === 'function'],
      [
        'calendarExtract.extractFromEmail',
        typeof window?.calendarExtract?.extractFromEmail === 'function',
      ],
      ...HIDDEN.map((selector) => [selector, Boolean(window?.document.querySelector(selector))]),
      ...PREFS.map((name) => [`pref:${name}`, isBool(name)]),
      ['alarm-service', ALARM_SERVICE in Cc],
    ].map(([name, isFound]) => ({ name, isFound }))
  }

  const toMs = (date) => {
    if (!date) return null
    if (date.isDate) return new Date(date.year, date.month, date.day).getTime()
    return cal.dtz.dateTimeToJsDate(date).getTime()
  }
  /** Kennung eines Vorkommens, gleich gebildet wie im Experiment calendarData */
  const toRecurrenceId = (date) => {
    if (!date) return null
    const { timezone } = date
    return (timezone.isUTC || timezone.isFloating ? date : date.getInTimezone(cal.dtz.UTC))
      .icalString
  }
  const typeOf = (item) => (item?.isTodo?.() ? 'task' : 'event')

  /** Thunderbird wollte sein Fenster für einen Termin oder eine Aufgabe öffnen */
  function describeDialog(item, mode) {
    const type = typeOf(item)
    if (!mode || mode === 'new' || !item?.id) return { kind: 'newItem', type }
    return {
      kind: 'openItem',
      type,
      calendarId: item.calendar?.id ?? null,
      id: item.id,
      recurrenceId: toRecurrenceId(item.recurrenceId),
      startMs: toMs(item.startDate ?? item.entryDate ?? item.dueDate),
      isReadOnly: mode === 'view',
    }
  }

  /** Leert die Liste und nimmt zurück, was sie vorgemerkt hat, das Letzte zuerst */
  function runBackwards(restores) {
    for (const restore of restores.splice(0).reverse()) {
      try {
        restore()
      } catch (error) {
        console.error('[Linus-Kalender] Rücknahme unvollständig', error)
      }
    }
  }

  this.oldCalendar = class extends ExtensionCommon.ExtensionAPIPersistent {
    isTakenOver = false
    /** Was beim Zurückgeben rückwärts abläuft */
    restores = []
    requestListeners = new Set()
    /** Standardwerte der zwei Einstellungen, wie sie vor der Übernahme galten */
    defaultsBefore = new Map()
    isEnforcing = false

    prefObserver = {
      QueryInterface: ChromeUtils.generateQI(['nsIObserver']),
      observe: (_subject, _topic, name) => this.turnOff(name),
    }

    PERSISTENT_EVENTS = {
      onRequest: ({ fire }) => {
        const listener = { fire }
        this.requestListeners.add(listener)
        return {
          unregister: () => {
            this.requestListeners.delete(listener)
          },
          convert(newFire) {
            listener.fire = newFire
          },
        }
      },
    }

    /** Meldet einen Wunsch; ein schlafendes Hintergrundskript wacht dafür auf */
    async request(window, request) {
      let windowId = null
      try {
        windowId = this.extension.windowManager.getWrapper(window)?.id ?? null
      } catch {
        // Ohne Nummer gilt das Fenster, das vorn ist
      }
      for (const listener of this.requestListeners) {
        try {
          if (listener.fire.wakeup) await listener.fire.wakeup()
          listener.fire.async({ ...request, windowId })
        } catch (error) {
          console.error('[Linus-Kalender] Wunsch an den alten Kalender nicht gemeldet', error)
        }
      }
    }

    /**
     * Ersetzt eine Funktion von Thunderbird. Solange die Übernahme gilt, läuft `run`; sonst und
     * nach dem Zurückgeben die Funktion von Thunderbird, auch wenn inzwischen ein anderes Add-in
     * dieselbe Stelle ersetzt hat.
     */
    patch(owner, name, run, restores = this.restores) {
      const original = owner?.[name]
      if (typeof original !== 'function') return
      const hadOwn = Object.hasOwn(owner, name)
      const api = this
      let isActive = true
      const replaced = function (...args) {
        if (!isActive || !api.isTakenOver) return original.apply(this, args)
        return run(args, original, this)
      }
      owner[name] = replaced
      restores.push(() => {
        isActive = false
        if (owner[name] !== replaced) return
        if (hadOwn) owner[name] = original
        else delete owner[name]
      })
    }

    takeOverWindow(window) {
      const { document, windowUtils } = window
      // Was dieses Fenster zurückbekommt. Schliesst es vorher, fällt das weg (V195): Sonst
      // hielte die Liste jedes geschlossene Fenster bis zum Ende der Sitzung im Speicher.
      const restores = []
      const forget = () => {
        restores.length = 0
        const index = this.restores.indexOf(restoreWindow)
        if (index >= 0) this.restores.splice(index, 1)
      }
      const restoreWindow = () => {
        window.removeEventListener('unload', forget)
        runBackwards(restores)
      }
      this.restores.push(restoreWindow)
      window.addEventListener('unload', forget, { once: true })

      windowUtils.loadSheetUsingURIString(SHEET, windowUtils.AUTHOR_SHEET)
      restores.push(() => {
        if (!window.closed) windowUtils.removeSheetUsingURIString(SHEET, windowUtils.AUTHOR_SHEET)
      })
      const ask = (request) => void this.request(window, request)
      const patch = (owner, name, run) => this.patch(owner, name, run, restores)
      // Thunderbirds Fenster für einen Termin oder eine Aufgabe, gleich woher es verlangt wird
      patch(window, 'openEventDialog', ([item, , mode]) => ask(describeDialog(item, mode)))
      // Davor stünde bei einer Serie Thunderbirds Frage «nur dieser oder alle»
      patch(window, 'modifyEventWithDialog', ([item]) => ask(describeDialog(item, 'modify')))
      // «Umwandeln in → Termin / Aufgabe» an einer Mail
      patch(window.calendarExtract, 'extractFromEmail', ([message, isEvent]) => {
        let messageId = null
        try {
          messageId = this.extension.messageManager.convert(message)?.id ?? null
        } catch (error) {
          console.error('[Linus-Kalender] Mail nicht erkannt', error)
        }
        ask({ kind: 'fromMail', type: isEvent ? 'event' : 'task', messageId })
      })
      const tabmail = document.getElementById('tabmail')
      if (!tabmail) return
      // Knöpfe, Menüs, Tastenkürzel und das Wiederherstellen beim Start öffnen den alten Tab hier
      patch(tabmail, 'openTab', ([mode, options, ...rest], original, self) => {
        if (!OLD_TABS.includes(mode)) return original.call(self, mode, options, ...rest)
        ask({
          kind: mode === 'tasks' ? 'tasksTab' : 'calendarTab',
          isBackground: options?.background === true,
        })
        return null
      })
      // Offene alte Tabs schliessen; an ihre Stelle tritt der Kalender-Tab
      const old = tabmail.tabInfo.filter((tab) => OLD_TABS.includes(tab.mode?.name))
      if (old.length === 0) return
      const wasShown = old.includes(tabmail.currentTabInfo)
      for (const tab of old) tabmail.closeTab(tab)
      ask({ kind: 'calendarTab', isBackground: !wasShown })
    }

    /**
     * Stellt die Einstellung für diese Sitzung ab, ohne etwas ins Profil zu schreiben: Es ändert
     * sich nur der Standardwert, und der gilt bis zum Ende von Thunderbird. Was der User selbst
     * abgestellt hat, bleibt unberührt.
     */
    turnOff(name) {
      if (!this.isTakenOver || this.isEnforcing) return
      if (!Services.prefs.getBoolPref(name, true)) return
      this.isEnforcing = true
      try {
        // Jemand hat sie wieder eingeschaltet, über dem Standard, der schon «aus» heisst
        if (this.defaultsBefore.has(name)) Services.prefs.clearUserPref(name)
        if (Services.prefs.getBoolPref(name, true)) {
          const defaults = Services.prefs.getDefaultBranch('')
          if (!this.defaultsBefore.has(name)) {
            this.defaultsBefore.set(name, defaults.getBoolPref(name, true))
          }
          defaults.setBoolPref(name, false)
        }
      } finally {
        this.isEnforcing = false
      }
    }

    restorePrefs() {
      const defaults = Services.prefs.getDefaultBranch('')
      for (const [name, before] of this.defaultsBefore) defaults.setBoolPref(name, before)
      this.defaultsBefore.clear()
    }

    async takeOver() {
      const checks = checksOf(await mainWindow())
      const total = checks.length
      // Auch ein zweiter Aufruf, der während des Wartens aufs Hauptfenster fertig wurde
      if (this.isTakenOver) return { isTakenOver: true, missing: [], total }
      const missing = checks.filter((check) => !check.isFound).map((check) => check.name)
      if (missing.length > 0) {
        console.error(
          `[Linus-Kalender] Thunderbirds Kalender wird nicht ersetzt; es fehlen: ${missing.join(', ')}`,
        )
        return { isTakenOver: false, missing, total }
      }
      this.isTakenOver = true
      for (const name of PREFS) {
        this.turnOff(name)
        Services.prefs.addObserver(name, this.prefObserver)
      }
      this.restores.push(() => {
        for (const name of PREFS) Services.prefs.removeObserver(name, this.prefObserver)
        this.restorePrefs()
      })
      // Gilt für jedes offene und jedes spätere Fenster
      ExtensionSupport.registerWindowListener(LISTENER_ID, {
        chromeURLs: [MAIN_WINDOW, MESSAGE_WINDOW],
        onLoadWindow: (window) => {
          try {
            this.takeOverWindow(window)
          } catch (error) {
            console.error('[Linus-Kalender] Fenster nicht übernommen', error)
          }
        },
      })
      this.restores.push(() => ExtensionSupport.unregisterWindowListener(LISTENER_ID))
      return { isTakenOver: true, missing: [], total }
    }

    release() {
      this.isTakenOver = false
      runBackwards(this.restores)
    }

    onShutdown(isAppShutdown) {
      // Beim Beenden von Thunderbird gibt es nichts zurückzugeben: Im Profil steht nichts
      if (!isAppShutdown) this.release()
    }

    getAPI(context) {
      const functions = {
        selfCheck: async () => ({
          thunderbird: Services.appinfo.version,
          checks: checksOf(await mainWindow()),
        }),
        takeOver: () => this.takeOver(),
        release: async () => this.release(),
        isTakenOver: async () => this.isTakenOver,
        // Die Zeile mit der Adresse `moz-extension://…` über dem eigenen Tab (V184). Benutzt wird
        // Thunderbirds eigener Schalter am Tab: Thunderbird stellt ihn bei jedem Seitenwechsel
        // selbst zurück, und andere Tabs kennen ihn nicht von uns.
        hideAddressBar: async () => {
          const root = context.xulBrowser?.closest('.contentTabInstance')
          if (!root?.querySelector('.contentTabToolbox')) return false
          root.setAttribute('tabtoolbar', 'false')
          return true
        },
        openSetup: async (kind, calendarId) => {
          // Das Fenster, in dem der Kalender-Tab steht; sonst das zuletzt benutzte Hauptfenster
          const own = context.xulBrowser?.ownerDocument?.defaultView
          openSetup(isReady(own) ? own : await mainWindow(), kind, calendarId)
        },
        // Thunderbirds eigener Abgleich (V193), wie hinter «Synchronisieren» im alten Tab: Jeder
        // eingeschaltete Kalender, der sich neu lesen lässt, liest neu. Thunderbird wartet das
        // Ende nicht ab; was sich ändert, meldet es wie sonst.
        refreshCalendars: async () => {
          if (Services.io.offline) throw new Error('offline')
          const calendars = cal.manager
            .getCalendars()
            .filter((calendar) => calendar.canRefresh && !calendar.getProperty('disabled'))
          for (const calendar of calendars) calendar.refresh()
          return calendars.length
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
        oldCalendar: {
          ...Object.fromEntries(Object.entries(functions).map(withMessage)),
          onRequest: new ExtensionCommon.EventManager({
            context,
            module: 'oldCalendar',
            event: 'onRequest',
            extensionApi: this,
          }).api(),
        },
      }
    }
  }
}
