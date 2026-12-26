// Das Über-Gespräch zwischen den Linus-Add-ins: Jedes beschreibt sich selbst (Version, Change-Log,
// verwendete Pakete, Vermerk und Lizenz), und jedes zeigt die Beschreibungen der anderen im Dialog
// «Einstellungen» unter «Über».
//
//   Frage:   { type: 'about' }
//   Antwort: LinusAbout
//
// Was von einem anderen Add-in kommt, wird geprüft: Unbekanntes fällt weg, Links gehen nur mit
// https ins Netz.
import { addonOf } from './addons'

export const LINUS_COPYRIGHT = 'Copyright (C) 2026 Li.O.'

export interface AboutChange {
  version: string
  /** JJJJ-MM-TT */
  date: string
  changes: string[]
}

export interface AboutLibrary {
  name: string
  version: string
  license: string
  npmUrl: string
  sourceUrl: string | null
}

export interface AboutLibraries {
  /** Im Add-in enthalten */
  bundled: AboutLibrary[]
  /** Nur zum Entwickeln, Prüfen und Bauen */
  tools: AboutLibrary[]
  /** Ein Satz unter den enthaltenen Paketen, etwa zu einem Baustein ohne npm-Seite */
  note?: string
}

/** Was ein Linus-Add-in unter «Über» von sich sagt */
export interface LinusAbout {
  name: string
  version: string
  copyright: string
  /** Adresse des Quellcodes; leer, wenn keine genannt ist */
  repository: string
  /** Ein Satz zur Lizenz */
  licenseNote: string
  notice: string
  license: string
  /** Die Neuerungen bis zur installierten Version, neueste zuerst */
  changelog: AboutChange[]
  /**
   * Veröffentlichte neuere Versionen; `null`: Das liess sich nicht prüfen. Fehlt die Angabe,
   * sieht das Add-in nicht selbst nach: Dann steht unter «Über» nichts dazu.
   */
  newer?: AboutChange[] | null
  libraries: AboutLibraries
}

export type AboutRequest = { type: 'about' }

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isText = (value: unknown): value is string => typeof value === 'string' && value !== ''
const textOf = (value: unknown): string => (typeof value === 'string' ? value : '')
const webOf = (value: unknown): string =>
  typeof value === 'string' && /^https:\/\/\S+$/.test(value) ? value : ''

const VERSION = /^\d+(\.\d+)*$/

/** Negativ, wenn `a` älter ist als `b` */
function compareVersions(a: string, b: string): number {
  const [left, right] = [a.split('.').map(Number), b.split('.').map(Number)]
  for (let at = 0; at < Math.max(left.length, right.length); at++) {
    const difference = (left[at] ?? 0) - (right[at] ?? 0)
    if (difference !== 0) return difference
  }
  return 0
}

/** Die Einträge mit gültiger Form, neueste zuerst; `null`: gar keine Liste */
function parseChanges(value: unknown): AboutChange[] | null {
  if (!Array.isArray(value)) return null
  return value
    .flatMap((entry): AboutChange[] => {
      if (!isRecord(entry) || typeof entry.version !== 'string' || !VERSION.test(entry.version)) {
        return []
      }
      if (typeof entry.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(entry.date)) return []
      const changes = Array.isArray(entry.changes) ? entry.changes.filter(isText) : []
      return [{ version: entry.version, date: entry.date, changes }]
    })
    .sort((a, b) => compareVersions(b.version, a.version))
}

function parseLibraries(value: unknown): AboutLibrary[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((library): AboutLibrary[] => {
    if (!isRecord(library) || !isText(library.name) || !webOf(library.npmUrl)) return []
    return [
      {
        name: library.name,
        version: textOf(library.version),
        license: textOf(library.license),
        npmUrl: webOf(library.npmUrl),
        sourceUrl: webOf(library.sourceUrl) || null,
      },
    ]
  })
}

export interface AboutParts {
  name: string
  version: string
  repository: string
  licenseNote: string
  notice: string
  license: string
  /** Der Change-Log, der mit dem Add-in ausgeliefert wird (`changelog.json`) */
  installed: unknown
  /** Der veröffentlichte Change-Log; `null`: nicht abrufbar. Weglassen, wer nicht nachsieht */
  published?: unknown
  libraries: { bundled: readonly AboutLibrary[]; tools: readonly AboutLibrary[] }
  libraryNote?: string
}

/** Die eine Stelle, an der ein Add-in sich für «Über» beschreibt: im eigenen Dialog und für die anderen */
export function buildAbout(parts: AboutParts): LinusAbout {
  const { version } = parts
  const upTo = (parseChanges(parts.installed) ?? []).filter(
    (entry) => compareVersions(entry.version, version) <= 0,
  )
  const published = parseChanges(parts.published)
  const newer = published?.filter((entry) => compareVersions(entry.version, version) > 0) ?? null
  return {
    name: parts.name,
    version,
    copyright: LINUS_COPYRIGHT,
    repository: parts.repository,
    licenseNote: parts.licenseNote,
    notice: parts.notice,
    license: parts.license,
    changelog: upTo,
    ...(parts.published !== undefined && { newer }),
    libraries: {
      bundled: [...parts.libraries.bundled],
      tools: [...parts.libraries.tools],
      ...(parts.libraryNote && { note: parts.libraryNote }),
    },
  }
}

/** `null`: Das Add-in fehlt, kennt die Frage noch nicht (ältere Version) oder sagt nichts Brauchbares */
export function parseSiblingAbout(addonId: string, answer: unknown): LinusAbout | null {
  const sibling = addonOf(addonId)
  if (!sibling || !isRecord(answer) || !isText(answer.version)) return null
  const changelog = parseChanges(answer.changelog)
  if (!changelog) return null
  const libraries = isRecord(answer.libraries) ? answer.libraries : {}
  return {
    name: textOf(answer.name).trim() || sibling.name,
    version: answer.version,
    copyright: textOf(answer.copyright),
    repository: webOf(answer.repository),
    licenseNote: textOf(answer.licenseNote),
    notice: textOf(answer.notice),
    license: textOf(answer.license),
    changelog,
    ...(answer.newer !== undefined && { newer: parseChanges(answer.newer) }),
    libraries: {
      bundled: parseLibraries(libraries.bundled),
      tools: parseLibraries(libraries.tools),
      ...(isText(libraries.note) && { note: libraries.note }),
    },
  }
}

/**
 * Die antwortende Seite, für `runtime.onMessageExternal`: Nur ein anderes Linus-Add-in bekommt die
 * Beschreibung, und nur auf `about`.
 *
 * @returns `undefined`: keine Antwort; die Frage kam von fremder Seite oder gehört nicht hierher
 */
export function answerAbout(
  ownId: string,
  describe: () => Promise<LinusAbout>,
  message: unknown,
  senderId: string | undefined,
): Promise<LinusAbout> | undefined {
  if (senderId === ownId || !addonOf(senderId)) return undefined
  return isRecord(message) && message.type === 'about' ? describe() : undefined
}

/**
 * Der veröffentlichte Change-Log, solange er rechtzeitig kommt. `null` bei einem Fehler oder nach
 * `ms`: «Über» wartet nicht auf das Netz.
 */
export function publishedWithin(load: () => Promise<unknown>, ms = 4000): Promise<unknown> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms)
    load().then(
      (published) => {
        clearTimeout(timer)
        resolve(published)
      },
      (error: unknown) => {
        clearTimeout(timer)
        console.warn('[Linus] Neue Version nicht geprüft', error)
        resolve(null)
      },
    )
  })
}
