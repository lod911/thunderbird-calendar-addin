import { parseSettings, type Settings } from '../core/settings/settings'
import type { StartSnapshot } from '../core/store/calendar-store'

const SETTINGS_KEY = 'settings'
const START_SNAPSHOT_KEY = 'startSnapshot'

export async function loadSettings(): Promise<Settings> {
  const stored = await messenger.storage.local.get(SETTINGS_KEY)
  return parseSettings(stored[SETTINGS_KEY])
}

export async function saveSettings(settings: Settings): Promise<void> {
  await messenger.storage.local.set({ [SETTINGS_KEY]: settings })
}

/** Der Stand vom letzten Mal, mit dem der Tab sofort etwas zeigt; ob er taugt, prüft der Speicher */
export async function loadStartSnapshot(): Promise<unknown> {
  const stored = await messenger.storage.local.get(START_SNAPSHOT_KEY)
  return stored[START_SNAPSHOT_KEY] ?? null
}

export async function saveStartSnapshot(snapshot: StartSnapshot): Promise<void> {
  await messenger.storage.local.set({ [START_SNAPSHOT_KEY]: snapshot })
}
