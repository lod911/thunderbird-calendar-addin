export function getAddonVersion(): string {
  return messenger.runtime.getManifest().version
}

/** Schliesst den Tab, in dem diese Seite steht: der Tab «Einstellungen» nach «Schliessen» */
export async function closeTab(): Promise<void> {
  const current = await messenger.tabs.getCurrent()
  if (current?.id !== undefined) await messenger.tabs.remove(current.id)
}

/** Öffnet eine Webadresse im Browser des Systems. Anderes als `https:` geht nicht hinaus. */
export async function openLink(url: string): Promise<void> {
  if (!URL.canParse(url) || new URL(url).protocol !== 'https:') return
  const { windows } = messenger as unknown as {
    windows: { openDefaultBrowser(url: string): Promise<void> }
  }
  await windows.openDefaultBrowser(url)
}
