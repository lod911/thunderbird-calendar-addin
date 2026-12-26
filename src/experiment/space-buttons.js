// Experiment spaceButtons: setzt die Knöpfe «Linus-Kalender» und «Linus-Aufgaben» in Thunderbirds
// Bereichsleiste direkt unter «Mail», in dieser Reihenfolge. Thunderbird hängt die Knöpfe von
// Add-ins sonst ans Ende, hinter «Chat»; die Schnittstelle `spaces` kennt keine Reihenfolge.
//
// Umgestellt werden nur die eigenen Knöpfe und ihre Zeilen im Aufklappmenü der Bereichsleiste.
// Angelegt und entfernt werden sie weiterhin von Thunderbird. Beim Abschalten des Add-ins stehen
// sie wieder dort, wo Thunderbird sie hingesetzt hat.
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

  function arrange(document) {
    const mail = document.getElementById(MAIL_BUTTON)
    if (mail) placeAfter(mail, present(document, OWN_BUTTONS))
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

  /** Zurück an den Ort, an den Thunderbird die Knöpfe von Add-ins setzt */
  function putBack(document) {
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

  this.spaceButtons = class extends ExtensionCommon.ExtensionAPI {
    /** Je Hauptfenster: die Beobachter, die neu eingesetzte Knöpfe an ihren Platz bringen */
    observers = new Map()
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
    }

    getAPI() {
      return {
        spaceButtons: {
          /** Ordnet jetzt, in jedem Hauptfenster; sonst geschieht es von selbst */
          arrange: async () => {
            this.onStartup()
            for (const window of Services.wm.getEnumerator('mail:3pane')) {
              if (window.document.readyState === 'complete') this.watch(window)
              arrange(window.document)
            }
          },
        },
      }
    }
  }
}
