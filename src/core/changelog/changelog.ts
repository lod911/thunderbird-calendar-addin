export interface ChangelogEntry {
  version: string
  /** JJJJ-MM-TT */
  date: string
  changes: string[]
}

const VERSION = /^\d+(\.\d+)*$/

/** Prüft die Form; die veröffentlichte Liste kommt aus dem Netz. Neueste Version zuerst. */
export function parseChangelog(value: unknown): ChangelogEntry[] {
  if (!Array.isArray(value) || !value.every(isEntry)) throw new Error('Kein gültiger Change-Log')
  return value.toSorted((a, b) => compareVersions(b.version, a.version))
}

/**
 * Macht aus der Liste der Releases von GitHub einen Change-Log: Version aus dem Tag, Neuerungen
 * aus den Aufzählungspunkten der Notiz. Entwürfe, Vorabversionen und Unlesbares fallen weg.
 */
export function releasesToChangelog(value: unknown): ChangelogEntry[] {
  if (!Array.isArray(value)) throw new Error('Keine gültige Liste von Releases')
  return value.flatMap((release: unknown) => {
    if (typeof release !== 'object' || release === null) return []
    const { tag_name, published_at, body, draft, prerelease } = release as Record<string, unknown>
    if (draft === true || prerelease === true) return []
    const version = typeof tag_name === 'string' ? tag_name.replace(/^v/, '') : ''
    if (!VERSION.test(version) || typeof published_at !== 'string') return []
    const changes = (typeof body === 'string' ? body : '')
      .split(/\r?\n/)
      .flatMap((line) => /^\s*[-*]\s+(.*\S)\s*$/.exec(line)?.[1] ?? [])
    return [{ version, date: published_at.slice(0, 10), changes }]
  })
}

/** Negativ, wenn `a` älter ist als `b`. */
export function compareVersions(a: string, b: string): number {
  const [left, right] = [a, b].map((version) => version.split('.').map(Number)) as [
    number[],
    number[],
  ]
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const difference = (left[i] ?? 0) - (right[i] ?? 0)
    if (difference !== 0) return difference
  }
  return 0
}

export const entriesUpTo = (entries: readonly ChangelogEntry[], version: string) =>
  entries.filter((entry) => compareVersions(entry.version, version) <= 0)

export const entriesAfter = (entries: readonly ChangelogEntry[], version: string) =>
  entries.filter((entry) => compareVersions(entry.version, version) > 0)

function isEntry(value: unknown): value is ChangelogEntry {
  if (typeof value !== 'object' || value === null) return false
  const { version, date, changes } = value as Record<string, unknown>
  return (
    typeof version === 'string' &&
    VERSION.test(version) &&
    typeof date === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    Array.isArray(changes) &&
    changes.every((change) => typeof change === 'string')
  )
}
