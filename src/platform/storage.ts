import { parseRecents, type RecentQuick, withRecent } from '../core/quick/quick'
import { parseSettings, type Settings } from '../core/settings/settings'
import type { StartSnapshot } from '../core/store/calendar-store'
import { parseTaskView, type TaskView } from '../core/tasks/task-view'
import { parseRecentCommands, withRecentCommand } from '../linus-common/commands'

const SETTINGS_KEY = 'settings'
const TASK_VIEW_KEY = 'taskView'
const START_SNAPSHOT_KEY = 'startSnapshot'
const RECENT_QUICK_KEY = 'recentQuick'
const RECENT_COMMANDS_KEY = 'recentCommands'

export async function loadSettings(): Promise<Settings> {
  const stored = await messenger.storage.local.get(SETTINGS_KEY)
  return parseSettings(stored[SETTINGS_KEY])
}

export async function saveSettings(settings: Settings): Promise<void> {
  await messenger.storage.local.set({ [SETTINGS_KEY]: settings })
}

/**
 * Die Einstellungen wurden gespeichert, auch von einem anderen Fenster des Add-ins (etwa dem
 * Fenster bei der Mail). Liefert die Funktion, die den Zuhörer wieder abmeldet.
 */
export function onSettingsChange(
  listener: (settings: Settings, before: Settings) => void,
): () => void {
  const onChanged = (
    changes: Record<string, { newValue?: unknown; oldValue?: unknown }>,
    area: string,
  ) => {
    const change = changes[SETTINGS_KEY]
    if (area === 'local' && change) {
      listener(parseSettings(change.newValue), parseSettings(change.oldValue))
    }
  }
  messenger.storage.onChanged.addListener(onChanged)
  return () => messenger.storage.onChanged.removeListener(onChanged)
}

/** Der Stand vom letzten Mal, mit dem der Tab sofort etwas zeigt; ob er taugt, prüft der Speicher */
export async function loadStartSnapshot(): Promise<unknown> {
  const stored = await messenger.storage.local.get(START_SNAPSHOT_KEY)
  return stored[START_SNAPSHOT_KEY] ?? null
}

export async function saveStartSnapshot(snapshot: StartSnapshot): Promise<void> {
  await messenger.storage.local.set({ [START_SNAPSHOT_KEY]: snapshot })
}

/** Die Ansicht des Tabs «Linus-Aufgaben», wie sie zuletzt stand; sonst die Ansicht des Starts */
export async function loadTaskView(): Promise<TaskView> {
  const stored = await messenger.storage.local.get(TASK_VIEW_KEY)
  return parseTaskView(stored[TASK_VIEW_KEY])
}

export async function saveTaskView(view: TaskView): Promise<void> {
  await messenger.storage.local.set({ [TASK_VIEW_KEY]: view })
}

/** «Zuletzt verwendet» der Schnellaktionen (V165), das Jüngste zuoberst */
export async function loadRecents(): Promise<RecentQuick[]> {
  const stored = await messenger.storage.local.get(RECENT_QUICK_KEY)
  return parseRecents(stored[RECENT_QUICK_KEY])
}

export async function rememberRecent(entry: RecentQuick): Promise<void> {
  await messenger.storage.local.set({ [RECENT_QUICK_KEY]: withRecent(await loadRecents(), entry) })
}

/** Die zuletzt im Befehlsmenü verwendeten Befehle, der jüngste zuerst */
export async function loadRecentCommands(): Promise<string[]> {
  const stored = await messenger.storage.local.get(RECENT_COMMANDS_KEY)
  return parseRecentCommands(stored[RECENT_COMMANDS_KEY])
}

export async function rememberCommand(key: string): Promise<void> {
  await messenger.storage.local.set({
    [RECENT_COMMANDS_KEY]: withRecentCommand(await loadRecentCommands(), key),
  })
}
