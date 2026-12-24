// Attrappe von `messenger` für die Tests der Oberfläche im Browser: Texte aus _locales/de.
import messages from '../../src/_locales/de/messages.json'

const texts: Record<string, { message: string } | undefined> = messages

/** Wie Thunderbird: `$1` bis `$9` im Text stehen für die mitgegebenen Werte */
export function fakeGetMessage(key: string, substitutions: string | string[] = []): string {
  const values = Array.isArray(substitutions) ? substitutions : [substitutions]
  return (texts[key]?.message ?? '').replace(
    /\$(\d)/g,
    (_, n: string) => values[Number(n) - 1] ?? '',
  )
}

export function installFakeMessenger(): void {
  const stored: Record<string, unknown> = {}
  const fake = {
    i18n: { getMessage: fakeGetMessage },
    storage: {
      local: {
        get: async (key: string) => (key in stored ? { [key]: stored[key] } : {}),
        set: async (values: Record<string, unknown>) => void Object.assign(stored, values),
      },
    },
  }
  ;(globalThis as { messenger?: unknown }).messenger = fake
}
