// Experiment spaceButtons: setzt die Knöpfe «Linus-Kalender» und «Linus-Aufgaben» in Thunderbirds
// Bereichsleiste direkt unter «Mail», in dieser Reihenfolge, und darunter einen Trennstrich.
// Thunderbird hängt die Knöpfe von Add-ins sonst ans Ende, hinter «Chat»; die Schnittstelle
// `spaces` kennt keine Reihenfolge.
//
// Umgestellt werden nur die eigenen Knöpfe und ihre Zeilen im Aufklappmenü der Bereichsleiste.
// Angelegt und entfernt werden sie weiterhin von Thunderbird. Beim Abschalten des Add-ins stehen
// sie wieder dort, wo Thunderbird sie hingesetzt hat, und der Trennstrich ist weg.
//
// Dazu sorgt es dafür, dass Thunderbirds oberste Symbolleiste in den Linus-Laschen sofort die
// gespeicherte Belegung zeigt (`ToolbarSync`).
/* global ExtensionCommon, ChromeUtils, Services */

{
  const { ExtensionSupport } = ChromeUtils.importESModule(
    'resource:///modules/ExtensionSupport.sys.mjs',
  )

  const LISTENER_ID = 'calendar-addin@lod911/space-buttons'
  const MAIN_WINDOW = 'chrome://messenger/content/messenger.xhtml'
  /** So nennt Thunderbird die Knöpfe: Kennung des Add-ins, dann der Name des Bereichs */
  const OWN_BUTTONS = [
    'calendar-addin_lod911-spacesButton-linus_kalender',
    'calendar-addin_lod911-spacesButton-linus_aufgaben',
  ]
  const SEPARATOR = 'calendar-addin_lod911-spacesSeparator'
  const MAIL_BUTTON = 'mailButton'
  const MAIL_MENU_ITEM = 'spacesPopupButtonMail'
  /** Hier setzt Thunderbird die Knöpfe und die Menüzeilen der Add-ins ein */
  const ADDON_BUTTONS = 'spacesToolbarAddonsContainer'
  const MENU = 'spacesButtonMenuPopup'
  const MENU_ADDONS_END = 'spacesPopupRevealSeparator'

  /** Setzt `elements` der Reihe nach hinter `anchor`; nur was nicht schon dort steht, wandert */
  function placeAfter(anchor, elements) {
    let previous = anchor
    for (const element of elements) {
      if (previous.nextElementSibling !== element) previous.after(element)
      previous = element
    }
  }

  const present = (document, ids) =>
    ids.map((id) => document.getElementById(id)).filter((element) => element !== null)

  /**
   * Der Trennstrich unter den eigenen Knöpfen: Er setzt sie von Thunderbirds eigenen ab. Er steht
   * direkt hinter dem letzten eigenen Knopf; ohne eigene Knöpfe unter «Mail» gibt es ihn nicht.
   */
  function placeSeparator(document, buttons) {
    const last = buttons.at(-1)
    const existing = document.getElementById(SEPARATOR)
    if (!last) {
      existing?.remove()
      return
    }
    const line = existing ?? document.createElementNS('http://www.w3.org/1999/xhtml', 'div')
    if (!existing) {
      line.id = SEPARATOR
      line.setAttribute('role', 'separator')
      // Ein feiner Strich in der Schriftfarbe der Leiste, quer über ihre Breite
      line.style.cssText =
        'flex: none; align-self: stretch; height: 1px; margin: 5px 7px; ' +
        'background: currentColor; opacity: 0.3; pointer-events: none;'
    }
    if (last.nextElementSibling !== line) last.after(line)
  }

  function arrange(document) {
    const mail = document.getElementById(MAIL_BUTTON)
    if (mail) {
      const buttons = present(document, OWN_BUTTONS)
      placeAfter(mail, buttons)
      placeSeparator(document, buttons)
    }
    const mailItem = document.getElementById(MAIL_MENU_ITEM)
    if (mailItem) {
      placeAfter(
        mailItem,
        present(
          document,
          OWN_BUTTONS.map((id) => `${id}-menuitem`),
        ),
      )
    }
  }

  /** Zurück an den Ort, an den Thunderbird die Knöpfe von Add-ins setzt; der Trennstrich geht weg */
  function putBack(document) {
    document.getElementById(SEPARATOR)?.remove()
    const home = document.getElementById(ADDON_BUTTONS)
    if (home) for (const button of present(document, OWN_BUTTONS)) home.append(button)
    const end = document.getElementById(MENU_ADDONS_END)
    if (!end) return
    for (const item of present(
      document,
      OWN_BUTTONS.map((id) => `${id}-menuitem`),
    )) {
      end.before(item)
    }
  }

  /**
   * Hält die oberste Symbolleiste eines Hauptfensters auf dem Bereich der gezeigten Linus-Lasche.
   *
   * Öffnet Thunderbird die Lasche eines Add-ins, merkt es sich deren Bereich erst nach dem Wechsel
   * und meldet ihn der Symbolleiste nicht mehr. Sie zeigt darum die Vorgabe statt der Belegung, die
   * der User gespeichert hat, bis er einmal die Lasche wechselt. `sync` holt die Meldung nach.
   */
  class ToolbarSync {
    /** Der Bereich, den Thunderbird der Symbolleiste zuletzt gemeldet hat */
    announced = undefined
    hasReported = false
    isStopped = false

    constructor(window) {
      this.window = window
      this.tabmail = window.document.getElementById('tabmail')
      this.spacesElement = window.document.getElementById('spacesToolbar')
      // Ohne `onTabPersist`: In der gespeicherten Sitzung soll nichts vom Add-in stehen
      this.monitor = {
        monitorName: 'linusKalenderToolbarMonitor',
        onTabTitleChanged() {},
        onTabSwitched: () => this.syncSoon(),
      }
    }

    onSpaceChange = (event) => {
      this.announced = event.detail
    }

    start() {
      this.safely(() => {
        this.spacesElement.addEventListener('spacechange', this.onSpaceChange)
        this.tabmail.registerTabMonitor(this.monitor)
      })
    }

    stop() {
      this.isStopped = true
      this.spacesElement?.removeEventListener('spacechange', this.onSpaceChange)
      this.safely(() => this.tabmail.unregisterTabMonitor(this.monitor))
    }

    /** Nach dem laufenden Aufruf, aber noch vor dem nächsten Bild: Dann kennt die Lasche ihren Bereich */
    syncSoon() {
      Promise.resolve().then(() => this.sync())
    }

    sync() {
      if (this.isStopped) return
      this.safely(() => {
        const toolbar = this.window.gSpacesToolbar
        const tab = this.tabmail.currentTabInfo
        // `null`: Thunderbird hat die Bereichsleiste dieses Fensters noch nicht aufgebaut
        if (!tab || toolbar.spaces === null) return
        const space = toolbar.spaces.find((candidate) => candidate.tabInSpace(tab))
        if (!OWN_BUTTONS.includes(space?.name)) return
        if (toolbar.currentSpace !== space) {
          toolbar.tabMonitor.onTabSwitched(tab)
        } else if (this.announced !== space) {
          this.spacesElement.dispatchEvent(
            new this.window.CustomEvent('spacechange', { detail: space }),
          )
        }
      })
    }

    /** Ein Fehler hält weder Thunderbird noch das Add-in auf; je Fenster steht er einmal im Protokoll */
    safely(run) {
      try {
        run()
      } catch (error) {
        if (this.hasReported) return
        this.hasReported = true
        console.error(
          '[Linus-Kalender] Gespeicherte Symbolleiste erscheint erst nach einem Wechsel der Lasche',
          error,
        )
      }
    }
  }

  this.spaceButtons = class extends ExtensionCommon.ExtensionAPI {
    /** Je Hauptfenster: die Beobachter, die neu eingesetzte Knöpfe an ihren Platz bringen */
    observers = new Map()
    /** Je Hauptfenster: der Abgleich der obersten Symbolleiste */
    toolbarSyncs = new Map()
    isWatching = false

    watch(window) {
      if (this.observers.has(window)) return
      const { document } = window
      const safely = () => {
        try {
          arrange(document)
        } catch (error) {
          console.error('[Linus-Kalender] Knöpfe der Bereichsleiste nicht geordnet', error)
        }
      }
      // Thunderbird setzt die Knöpfe ein, sobald das Hintergrundskript sie anlegt, und in jedem
      // neuen Fenster von neuem
      const observer = new window.MutationObserver(safely)
      for (const id of [ADDON_BUTTONS, MENU]) {
        const place = document.getElementById(id)
        if (place) observer.observe(place, { childList: true })
      }
      this.observers.set(window, observer)
      safely()
      const toolbarSync = new ToolbarSync(window)
      this.toolbarSyncs.set(window, toolbarSync)
      toolbarSync.start()
    }

    /** Mit dem Add-in (`events` im Manifest), noch vor dem Hintergrundskript */
    onStartup() {
      if (this.isWatching) return
      this.isWatching = true
      ExtensionSupport.registerWindowListener(LISTENER_ID, {
        chromeURLs: [MAIN_WINDOW],
        onLoadWindow: (window) => this.watch(window),
        onUnloadWindow: (window) => {
          this.observers.get(window)?.disconnect()
          this.observers.delete(window)
          this.toolbarSyncs.get(window)?.stop()
          this.toolbarSyncs.delete(window)
        },
      })
    }

    onShutdown(isAppShutdown) {
      if (!this.isWatching) return
      this.isWatching = false
      ExtensionSupport.unregisterWindowListener(LISTENER_ID)
      for (const [window, observer] of this.observers) {
        observer.disconnect()
        // Beim Beenden von Thunderbird gibt es nichts zurückzustellen
        if (isAppShutdown) continue
        try {
          putBack(window.document)
        } catch (error) {
          console.error('[Linus-Kalender] Knöpfe der Bereichsleiste nicht zurückgestellt', error)
        }
      }
      this.observers.clear()
      if (!isAppShutdown) for (const toolbarSync of this.toolbarSyncs.values()) toolbarSync.stop()
      this.toolbarSyncs.clear()
    }

    getAPI() {
      return {
        spaceButtons: {
          /**
           * Ordnet jetzt, in jedem Hauptfenster, und gleicht die oberste Symbolleiste ab; sonst
           * geschieht beides von selbst
           */
          arrange: async () => {
            this.onStartup()
            for (const window of Services.wm.getEnumerator('mail:3pane')) {
              if (window.document.readyState === 'complete') this.watch(window)
              arrange(window.document)
              this.toolbarSyncs.get(window)?.sync()
            }
          },
        },
      }
    }
  }
}
