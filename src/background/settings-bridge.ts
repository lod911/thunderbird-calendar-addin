// Einstellungs-Gespräch, Seite Linus-Kalender: Die anderen Linus-Add-ins fragen nach den
// Einstellungen und ändern sie, Linus-Kalender antwortet und speichert. Eine Änderung von aussen
// wirkt wie eine im eigenen Dialog: Sie steht im Speicher, und jede offene Seite des Add-ins zieht
// über dessen Ereignis nach. Keinem anderen Absender wird geantwortet.
import { isSibling, type SettingsAnswer } from '../core/settings/conversation'
import { type DescribeContext, describeSettings, withSetting } from '../core/settings/describe'
import type { Settings } from '../core/settings/settings'

export interface SettingsBridgeApi {
  /** So heisst das Add-in in Thunderbird */
  name(): string
  /** Die gespeicherten Einstellungen, geprüft */
  loadSettings(): Promise<Settings>
  saveSettings(settings: Settings): Promise<void>
  /** Was die Beschreibung ausser den Einstellungen braucht: Texte, Kalender, Stand der Übernahme */
  context(): Promise<DescribeContext>
}

type Request = { type?: unknown } & Record<string, unknown>

/** @returns `undefined`: keine Antwort; die Frage kam von fremder Seite oder gehört nicht hierher */
export type AnswerSettings = (
  message: unknown,
  senderId: string | undefined,
) => Promise<SettingsAnswer> | undefined

export function createSettingsBridge(api: SettingsBridgeApi): AnswerSettings {
  const read = () => Promise.all([api.loadSettings(), api.context()])
  const describe = async (): Promise<SettingsAnswer> => {
    const [settings, context] = await read()
    return { name: api.name(), sections: describeSettings(settings, context) }
  }
  const change = async (key: unknown, value: unknown): Promise<SettingsAnswer> => {
    const [settings, context] = await read()
    const changed = withSetting(settings, context, key, value)
    if (changed) await api.saveSettings(changed)
    return {
      name: api.name(),
      changed: changed !== null,
      sections: describeSettings(changed ?? settings, context),
    }
  }
  // Der Reihe nach: Zwei Änderungen zur selben Zeit läsen sonst beide den alten Stand, und die
  // zweite überschriebe die erste. Ein Fehler geht an den Fragenden und hält die Reihe nicht auf.
  let work: Promise<unknown> = Promise.resolve()
  const inTurn = (run: () => Promise<SettingsAnswer>): Promise<SettingsAnswer> => {
    const done = work.then(run)
    work = done.catch(() => {})
    return done
  }
  return (message, senderId) => {
    if (!isSibling(senderId)) return undefined
    const request = (typeof message === 'object' && message !== null ? message : {}) as Request
    switch (request.type) {
      case 'settings':
        return inTurn(describe)
      case 'setSetting':
        return inTurn(() => change(request.key, request.value))
    }
    return undefined
  }
}
