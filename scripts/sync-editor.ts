// Legt das Abbild des Editor-Bausteins aus Linus-Mail in vendor/linus-editor/ ab.
// Geändert wird der Baustein nur in Linus-Mail; hier liegt eine geprüfte Kopie, damit dieses
// Repository für sich allein baut.
// Aufruf: npm run sync-editor   (Linus-Mail liegt als Nachbarordner thunderbird-mail-addin)
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const SOURCE_FILE = 'SOURCE.json'

export interface SourceInfo {
  name: string
  source: string
  path: string
  version: string
  files: number
  sha256: string
}

export interface ModuleFile {
  /** Pfad im Baustein, mit «/» getrennt */
  file: string
  text: string
}

/** Der Code des Bausteins ohne seine Tests, nach Pfad geordnet */
export function readModule(dir: string): ModuleFile[] {
  return fs
    .readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .map((file) => file.split(path.sep).join('/'))
    .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
    .sort()
    .map((file) => ({ file, text: fs.readFileSync(path.join(dir, file), 'utf8') }))
}

export function checksumOf(files: ModuleFile[]): string {
  const hash = createHash('sha256')
  for (const { file, text } of files) hash.update(`${file}\n${text}\n`)
  return hash.digest('hex')
}

function versionOf(files: ModuleFile[]): string {
  const entry = files.find(({ file }) => file === 'index.ts')?.text ?? ''
  const version = /EDITOR_MODULE_VERSION = '(\d+\.\d+\.\d+)'/.exec(entry)?.[1]
  if (!version) throw new Error('Der Einstieg des Bausteins nennt keine Version')
  return version
}

export function syncEditor(sourceDir: string, targetDir: string): SourceInfo {
  const files = readModule(sourceDir)
  fs.rmSync(targetDir, { recursive: true, force: true })
  for (const { file, text } of files) {
    fs.mkdirSync(path.dirname(path.join(targetDir, file)), { recursive: true })
    fs.writeFileSync(path.join(targetDir, file), text)
  }
  const info: SourceInfo = {
    name: 'Linus-Editor-Baustein',
    source: 'https://github.com/lod911/thunderbird-mail-addin',
    path: 'src/editor-module',
    version: versionOf(files),
    files: files.length,
    sha256: checksumOf(files),
  }
  fs.writeFileSync(path.join(targetDir, SOURCE_FILE), `${JSON.stringify(info, null, 2)}\n`)
  return info
}

/**
 * Prüft das Abbild gegen seine Prüfsumme und, wo die Quelle vorhanden ist, gegen die Quelle.
 * @returns Was nicht stimmt; leer, wenn alles passt
 */
export function verifySnapshot(targetDir: string, sourceDir?: string): string[] {
  const info = JSON.parse(fs.readFileSync(path.join(targetDir, SOURCE_FILE), 'utf8')) as SourceInfo
  const problems: string[] = []
  if (checksumOf(readModule(targetDir)) !== info.sha256) {
    problems.push('Das Abbild passt nicht zu seiner Prüfsumme: Geändert wird nur in der Quelle.')
  }
  if (sourceDir && checksumOf(readModule(sourceDir)) !== info.sha256) {
    problems.push('Die Quelle hat sich geändert: «npm run sync-editor» ausführen.')
  }
  return problems
}

const isCli =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isCli) {
  const repo = path.resolve(import.meta.dirname, '..')
  const source = path.resolve(repo, '../thunderbird-mail-addin/src/editor-module')
  if (!fs.existsSync(source)) {
    console.error('Linus-Mail fehlt als Nachbarordner «thunderbird-mail-addin».')
    process.exit(1)
  }
  const info = syncEditor(source, path.join(repo, 'vendor/linus-editor'))
  console.log(`Editor-Baustein ${info.version}: ${info.files} Dateien, sha256 ${info.sha256}`)
}
