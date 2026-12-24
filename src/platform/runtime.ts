export function getAddonVersion(): string {
  return messenger.runtime.getManifest().version
}

/** Öffnet eine Webadresse im Browser des Systems. Anderes als `https:` geht nicht hinaus. */
export async function openLink(url: string): Promise<void> {
  if (!URL.canParse(url) || new URL(url).protocol !== 'https:') return
  const { windows } = messenger as unknown as {
    windows: { openDefaultBrowser(url: string): Promise<void> }
  }
  await windows.openDefaultBrowser(url)
}
