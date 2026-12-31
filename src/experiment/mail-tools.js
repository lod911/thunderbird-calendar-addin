// Experiment mailTools: löst an der gewählten Mail Thunderbirds eigene Befehle aus, genau so, wie
// es sein Kontextmenü tut. So gelten Thunderbirds Regeln mit: Spam lernt dazu und verschiebt nach
// den Einstellungen des Kontos, Löschen fragt im Papierkorb nach und wählt die nächste Mail.
//
// Der Befehl trifft nur, was gewählt ist. Darum gilt er einzig, wenn genau eine Mail gewählt ist
// und es die ist, für die das Befehlsmenü geöffnet wurde. Sonst geschieht nichts.
//
// Dazu setzt es die Menüs der Linus-Add-ins im Rechtsklick-Menü einer Mail nach oben (K8.7).
/* global Cc, Ci, Cu, ExtensionCommon, ExtensionUtils, Services */

{
  const COMMANDS = ['cmd_markAsJunk', 'cmd_deleteMessage']

  /** Jede Fläche, die gerade eine Mail zeigt: Hauptfenster, Mail im Tab, Mail im eigenen Fenster */
  function* mailViews() {
    for (const window of Services.wm.getEnumerator('mail:3pane')) {
      const tabmail = window.document.getElementById('tabmail')
      const about = tabmail?.currentAbout3Pane ?? tabmail?.currentAboutMessage
      if (about) yield about
    }
    for (const window of Services.wm.getEnumerator('mail:messageWindow')) {
      const about = window.document.getElementById('messageBrowser')?.contentWindow
      if (about) yield about
    }
  }

  const showsOnly = (about, headerMessageId) => {
    const view = about.gDBView
    return view?.numSelected === 1 && view.hdrForFirstSelectedMessage?.messageId === headerMessageId
  }

  function runCommand(command, headerMessageId) {
    if (!COMMANDS.includes(command)) throw new Error(`Unbekannter Befehl: ${command}`)
    for (const about of mailViews()) {
      if (!showsOnly(about, headerMessageId)) continue
      const controller = about.commandController
      if (!controller?.isCommandEnabled(command)) continue
      controller.doCommand(command)
      return true
    }
    return false
  }

  /** Dieselben Mails, die Linus-Mail in diesem Hauptfenster verschöbe */
  function markedMailsOf(window) {
    const tabmail = window.document.getElementById('tabmail')
    if (!tabmail?.currentTabInfo) return []
    const list = tabmail.currentAbout3Pane
    const mails = list
      ? (list.gDBView?.getSelectedMsgHdrs() ?? [])
      : [tabmail.currentAboutMessage?.gMessage]
    return [...mails].filter((mail) => mail?.folder)
  }

  /**
   * Steht für genau diese Mails. Linus-Mail rechnet in `mail-actions.js` gleich; die Regel steht in
   * `linus-common/README.md`. Weicht eine Seite ab, sind alle Quick Actions gesperrt.
   */
  function fingerprintOf(mails) {
    const text = mails
      .map(({ folder, messageKey, messageId }) => `${folder.URI}#${messageKey} ${messageId}`)
      .sort()
      .join('\n')
    const { TextEncoder } = Cu.getGlobalForObject(Services)
    const bytes = new TextEncoder().encode(text)
    const hash = Cc['@mozilla.org/security/hash;1'].createInstance(Ci.nsICryptoHash)
    hash.init(Ci.nsICryptoHash.SHA256)
    hash.update(bytes, bytes.length)
    return hash.finish(true)
  }

  // Die Menüs der Linus-Add-ins stehen im Rechtsklick-Menü einer Mail zuoberst, gleich unter
  // Thunderbirds Zeile mit den Symbolen (K8.7). Thunderbird hängt die Menüs der Add-ins sonst ans
  // Ende. Linus-Mail bringt dieselbe Regel mit: Wer zuerst kommt, ordnet; der andere findet alles
  // am Platz. Die Reihenfolge ist fest: Linus-Editor, Linus-Kalender.
  const OWN_MENUS = ['mail-addin_lod911-menuitem-', 'calendar-addin_lod911-menuitem-']
  const SEPARATOR_ID = 'linus-menus-separator'
  const NAVIGATION_END = 'mailContext-sep-navigation'

  function arrangeMenus(menu) {
    const children = [...menu.children]
    const own = OWN_MENUS.flatMap((prefix) => children.filter(({ id }) => id.startsWith(prefix)))
    let separator = children.find(({ id }) => id === SEPARATOR_ID)
    if (own.length === 0) {
      separator?.remove()
      return
    }
    if (!separator) {
      separator = menu.ownerDocument.createXULElement('menuseparator')
      separator.id = SEPARATOR_ID
    }
    const wanted = [...own, separator]
    const anchor = children.find(({ id }) => id === NAVIGATION_END) ?? null
    let node = anchor ? anchor.nextElementSibling : menu.firstElementChild
    const isPlaced = wanted.every((element) => {
      const isHere = node === element
      node = node?.nextElementSibling ?? null
      return isHere
    })
    // Nur umstellen, wenn etwas nicht stimmt: Jede Änderung ruft diese Funktion wieder auf
    if (!isPlaced) {
      if (anchor) anchor.after(...wanted)
      else menu.prepend(...wanted)
    }
    // Thunderbirds Trennlinie vor den Menüs der Add-ins stünde sonst allein
    for (const line of menu.querySelectorAll(':scope > .webextension-group-separator')) {
      const next = line.nextElementSibling
      line.hidden = !next || wanted.includes(next)
    }
  }

  const watchedMenus = new WeakSet()

  /** Thunderbird meldet jedes Rechtsklick-Menü, bevor es erscheint */
  const menuObserver = {
    observe(subject) {
      const menu = subject?.wrappedJSObject?.menu
      if (menu?.id !== 'mailContext' || watchedMenus.has(menu)) return
      watchedMenus.add(menu)
      const view = menu.ownerDocument.defaultView
      // Thunderbird setzt die Menüs der Add-ins beim Öffnen ein und noch einmal, sobald deren
      // Hintergrundskript sie beschriftet hat
      const changes = new view.MutationObserver(() => arrangeMenus(menu))
      changes.observe(menu, { childList: true })
      const onHidden = (event) => {
        if (event.target !== menu) return
        menu.removeEventListener('popuphidden', onHidden)
        changes.disconnect()
        watchedMenus.delete(menu)
        menu.querySelector(`:scope > #${SEPARATOR_ID}`)?.remove()
      }
      menu.addEventListener('popuphidden', onHidden)
      Promise.resolve().then(() => arrangeMenus(menu))
    },
  }

  this.mailTools = class extends ExtensionCommon.ExtensionAPI {
    /** Mit dem Add-in (`events` im Manifest), noch vor dem Hintergrundskript */
    onStartup() {
      if (this.isObserving) return
      this.isObserving = true
      Services.obs.addObserver(menuObserver, 'on-build-contextmenu')
    }

    onShutdown() {
      if (!this.isObserving) return
      this.isObserving = false
      Services.obs.removeObserver(menuObserver, 'on-build-contextmenu')
    }

    getAPI() {
      return {
        mailTools: {
          // Ohne das meldet Thunderbird dem Add-in nur «An unexpected error occurred»
          runCommand: async (command, headerMessageId) => {
            try {
              return runCommand(command, headerMessageId)
            } catch (error) {
              throw new ExtensionUtils.ExtensionError(error?.message ?? String(error))
            }
          },
          // Kein «await» dazwischen: Mail, Zahl und Fingerabdruck gelten für dieselben Mails
          markedMails: async (windowId) => {
            const mails = markedMailsOf(this.extension.windowManager.get(windowId).window)
            const [only] = mails
            const messageId =
              mails.length === 1 ? (this.extension.messageManager.convert(only)?.id ?? null) : null
            return { count: mails.length, messageId, selection: fingerprintOf(mails) }
          },
        },
      }
    }
  }
}
