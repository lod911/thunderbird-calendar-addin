// Schreibt die Notiz eines Release auf GitHub aus src/changelog.json. Installierte Versionen lesen
// daraus, was die neue bringt (Lasche «Change-Log»): jede Neuerung eine Zeile, die mit «- » beginnt.
// Aufruf: node scripts/release-notes.ts <version> > notiz.md
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

interface Entry {
  version: string
  changes: string[]
}

export function releaseNotes(changelog: Entry[], version: string): string {
  const entry = changelog.find((candidate) => candidate.version === version)
  if (!entry) throw new Error(`src/changelog.json hat keinen Eintrag für ${version}.`)
  if (entry.changes.length === 0) throw new Error(`Der Eintrag für ${version} ist leer.`)
  return entry.changes.map((change) => `- ${change.replace(/\s+/g, ' ').trim()}\n`).join('')
}

async function main([version]: string[]): Promise<void> {
  if (!version) throw new Error('Aufruf: release-notes.ts <version>')
  const file = fileURLToPath(new URL('../src/changelog.json', import.meta.url))
  process.stdout.write(releaseNotes(JSON.parse(await readFile(file, 'utf8')), version))
}

const isCli =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isCli) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error)
    process.exitCode = 1
  })
}
