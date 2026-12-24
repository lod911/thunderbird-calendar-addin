// Attrappe von `messenger` für die Tests der Oberfläche im Browser: Texte aus _locales/de.
import messages from '../../src/_locales/de/messages.json'

const texts: Record<string, { message: string } | undefined> = messages

export function installFakeMessenger(): void {
  const fake = { i18n: { getMessage: (key: string) => texts[key]?.message ?? '' } }
  ;(globalThis as { messenger?: unknown }).messenger = fake
}
