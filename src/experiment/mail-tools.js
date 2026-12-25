// Experiment mailTools: löst an der gewählten Mail Thunderbirds eigene Befehle aus, genau so, wie
// es sein Kontextmenü tut. So gelten Thunderbirds Regeln mit: Spam lernt dazu und verschiebt nach
// den Einstellungen des Kontos, Löschen fragt im Papierkorb nach und wählt die nächste Mail.
//
// Der Befehl trifft nur, was gewählt ist. Darum gilt er einzig, wenn genau eine Mail gewählt ist
// und es die ist, für die das Befehlsmenü geöffnet wurde. Sonst geschieht nichts.
/* global ExtensionCommon, ExtensionUtils, Services */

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

  this.mailTools = class extends ExtensionCommon.ExtensionAPI {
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
        },
      }
    }
  }
}
