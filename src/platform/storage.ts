import { parseSettings, type Settings } from '../core/settings/settings'

const SETTINGS_KEY = 'settings'

export async function loadSettings(): Promise<Settings> {
  const stored = await messenger.storage.local.get(SETTINGS_KEY)
  return parseSettings(stored[SETTINGS_KEY])
}

export async function saveSettings(settings: Settings): Promise<void> {
  await messenger.storage.local.set({ [SETTINGS_KEY]: settings })
}
