// Liste der verwendeten npm-Pakete für die Lasche «3rd-Party Libraries» in den Einstellungen.
// vite.config.ts stellt sie beim Build als Modul «virtual:libraries» bereit.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export interface Library {
  name: string
  version: string
  license: string
  npmUrl: string
  /** Ablage des Quellcodes laut package.json des Pakets, wie sie auch npm zeigt */
  sourceUrl: string | null
}

export interface Libraries {
  /** Im Add-in enthalten, samt dem, was diese Pakete selbst brauchen */
  bundled: Library[]
  /** Nur zum Entwickeln, Prüfen und Bauen */
  tools: Library[]
}

type Repository = string | { url?: string; directory?: string }

interface PackageJson {
  name: string
  version: string
  license?: string
  repository?: Repository
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
}

export function readLibraries(root: string): Libraries {
  const read = (folder: string): PackageJson =>
    JSON.parse(readFileSync(join(root, folder, 'package.json'), 'utf8'))
  const project = read('.')
  const bundled = new Map<string, PackageJson>()
  const collect = (dependencies: Record<string, string> = {}) => {
    for (const name of Object.keys(dependencies)) {
      if (bundled.has(name)) continue
      const found = read(join('node_modules', name))
      bundled.set(name, found)
      collect(found.dependencies)
    }
  }
  collect(project.dependencies)
  const tools = Object.keys(project.devDependencies ?? {}).map((name) =>
    read(join('node_modules', name)),
  )
  return { bundled: toLibraries([...bundled.values()]), tools: toLibraries(tools) }
}

/** Webadresse zur Angabe `repository` in einer package.json */
export function sourceUrlOf(repository: Repository | undefined): string | null {
  const { url, directory } =
    typeof repository === 'string' ? { url: repository, directory: undefined } : (repository ?? {})
  if (!url) return null
  const address = url
    .replace(/^git\+/, '')
    .replace(/^(github:)?(?=[\w.-]+\/[\w.-]+$)/, 'https://github.com/')
    .replace(/^(git|ssh):\/\/(git@)?/, 'https://')
    .replace(/^git@([^:]+):/, 'https://$1/')
    .replace(/\.git$/, '')
  if (!address.startsWith('https://')) return null
  return directory ? `${address}/tree/HEAD/${directory}` : address
}

function toLibraries(packages: PackageJson[]): Library[] {
  return packages
    .map(({ name, version, license, repository }) => ({
      name,
      version,
      license: license ?? 'unbekannt',
      npmUrl: `https://www.npmjs.com/package/${name}`,
      sourceUrl: sourceUrlOf(repository),
    }))
    .toSorted((a, b) => a.name.localeCompare(b.name))
}
