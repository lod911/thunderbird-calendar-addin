// Veröffentlicht die Version aus package.json von diesem Rechner aus, ohne GitHub Actions: prüft
// und packt in einem frischen Klon, setzt den Tag und legt das Release mit .xpi und updates.json an.
// Aufruf: npm run release               veröffentlichen
//         npm run release -- --dry-run  alles ausser Tag und Release; Ergebnis in artifacts/
// Braucht die angemeldete GitHub CLI (`gh auth status`). Diese Datei ist in allen Linus-Add-ins gleich.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { xpiFileName } from './pack-xpi.ts'
import { releaseNotes } from './release-notes.ts'
import { addXpi, type UpdatesJson } from './update-manifest.ts'

/** Dieselben Prüfungen wie in .github/workflows/ci.yml; was ein Add-in nicht kennt, entfällt */
const CHECKS = ['lint', 'test', 'test:browser', 'test:e2e']

export interface ReleaseOptions {
  root: string
  /** Alles ausser Tag und Release */
  isDryRun: boolean
  env: NodeJS.ProcessEnv
  log(line: string): void
}

/** Ob `version` neuer ist als `other`; beide nur Zahlen mit Punkten */
function isNewer(version: string, other: string): boolean {
  const [a, b] = [version, other].map((text) => text.split('.').map(Number))
  for (const index of [0, 1, 2]) {
    const difference = (a?.[index] ?? 0) - (b?.[index] ?? 0)
    if (difference !== 0) return difference > 0
  }
  return false
}

export async function release({ root, isDryRun, env, log }: ReleaseOptions): Promise<void> {
  const run = (cwd: string, command: string, ...args: string[]): string => {
    const { status, stdout, stderr, error } = spawnSync(command, args, {
      cwd,
      env: { ...env, GH_PROMPT_DISABLED: '1' },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 256 * 1024 * 1024,
    })
    if (error) throw new Error(`«${command}» lässt sich nicht starten: ${error.message}`)
    if (status !== 0) {
      const tail = `${stdout}\n${stderr}`.trim().split('\n').slice(-60).join('\n')
      throw new Error(`«${[command, ...args].join(' ')}» ist gescheitert:\n${tail}`)
    }
    return stdout.trim()
  }
  const git = (...args: string[]) => run(root, 'git', ...args)
  const gh = (...args: string[]) => run(root, 'gh', ...args)

  const readJson = async (file: string) => JSON.parse(await readFile(file, 'utf8'))
  const { name, version, scripts } = (await readJson(join(root, 'package.json'))) as {
    name: string
    version: string
    scripts: Record<string, string>
  }
  const tag = `v${version}`
  const xpiName = xpiFileName(name, version)

  // Veröffentlicht wird genau, was auf GitHub steht
  if (git('status', '--porcelain')) throw new Error('Es gibt Änderungen, die nicht committet sind.')
  if (git('rev-parse', '--abbrev-ref', 'HEAD') !== 'main') {
    throw new Error('Veröffentlicht wird nur vom Branch «main».')
  }
  git('fetch', '--quiet', 'origin', 'main')
  const commit = git('rev-parse', 'HEAD')
  if (git('rev-parse', 'FETCH_HEAD') !== commit) {
    throw new Error('Dieser Stand ist nicht auf GitHub: zuerst pushen oder holen.')
  }
  const notes = releaseNotes(await readJson(join(root, 'src/changelog.json')), version)

  const { nameWithOwner } = JSON.parse(gh('repo', 'view', '--json', 'nameWithOwner')) as {
    nameWithOwner: string
  }
  const releases = JSON.parse(
    gh('release', 'list', '--limit', '200', '--json', 'tagName,isDraft'),
  ) as { tagName: string; isDraft: boolean }[]
  if (releases.some(({ tagName }) => tagName === tag)) {
    throw new Error(`${version} ist schon veröffentlicht (oder liegt als Entwurf auf GitHub).`)
  }
  const published = releases
    .filter(({ isDraft }) => !isDraft)
    .map(({ tagName }) => tagName.slice(1))
  const newer = published.find((other) => !isNewer(version, other))
  if (newer) throw new Error(`${version} ist nicht neuer als ${newer}.`)
  // Bei einem Tag mit eigener Notiz nennt die Zeile mit ^{} den Commit
  const remoteTag = git('ls-remote', 'origin', `refs/tags/${tag}`, `refs/tags/${tag}^{}`)
    .split('\n')
    .at(-1)
    ?.split('\t')[0]
  if (remoteTag && remoteTag !== commit) {
    throw new Error(`Der Tag ${tag} steht auf GitHub auf einem anderen Commit.`)
  }

  const work = await mkdtemp(join(tmpdir(), `${name}-release-`))
  try {
    const clone = join(work, 'klon')
    const files = join(work, 'dateien')
    await mkdir(files)
    const step = (label: string, action: () => void) => {
      const start = Date.now()
      action()
      log(`${label}: in Ordnung (${Math.round((Date.now() - start) / 1000)} s)`)
    }
    git('clone', '--quiet', root, clone)
    step('Frische Installation', () => run(clone, 'npm', 'ci', '--no-audit', '--no-fund'))
    for (const check of [...CHECKS.filter((script) => scripts[script]), 'pack-xpi']) {
      step(check, () => run(clone, 'npm', 'run', check))
    }

    const content = await readFile(join(clone, 'artifacts', xpiName))
    let previous: UpdatesJson = { addons: {} }
    if (published.length > 0) {
      // Fehlt die Datei des Vorgängers, wird abgebrochen: Sonst verschwänden die alten Einträge
      gh('release', 'download', '--pattern', 'updates.json', '--dir', work)
      previous = await readJson(join(work, 'updates.json'))
    }
    const downloadUrl = `https://github.com/${nameWithOwner}/releases/download`
    const updates = addXpi(previous, { content, fileName: xpiName }, downloadUrl, version)
    await writeFile(join(files, xpiName), content)
    await writeFile(join(files, 'updates.json'), `${JSON.stringify(updates, null, 2)}\n`)
    await writeFile(join(files, 'notes.md'), notes)

    if (isDryRun) {
      const target = join(root, 'artifacts', `release-${version}`)
      await rm(target, { recursive: true, force: true })
      await cp(files, target, { recursive: true })
      log(`Trockenlauf: ${tag} ist bereit, nichts ist veröffentlicht. Dateien: ${target}`)
      return
    }

    if (!remoteTag) git('push', '--quiet', 'origin', `${commit}:refs/tags/${tag}`)
    try {
      gh(
        ...['release', 'create', tag, join(files, xpiName), join(files, 'updates.json')],
        ...['--title', tag, '--notes-file', join(files, 'notes.md'), '--verify-tag', '--latest'],
      )
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : String(cause)
      throw new Error(`Der Tag steht, das Release fehlt. Nochmals ausführen.\n${reason}`)
    }

    // Was Thunderbird ab jetzt bekommt: updates.json am neuesten Release und die .xpi dazu
    const online = join(work, 'online')
    await mkdir(online)
    gh('release', 'download', '--pattern', 'updates.json', '--dir', online)
    gh('release', 'download', tag, '--pattern', xpiName, '--dir', online)
    const sha256 = createHash('sha256')
      .update(await readFile(join(online, xpiName)))
      .digest('hex')
    const entries = Object.values(
      ((await readJson(join(online, 'updates.json'))) as UpdatesJson).addons,
    )
    const entry = entries.flatMap((addon) => addon.updates).find((e) => e.version === version)
    if (entry?.update_hash !== `sha256:${sha256}`) {
      throw new Error(`${tag} ist veröffentlicht, aber die Prüfsumme der .xpi stimmt nicht.`)
    }
    log(`Veröffentlicht: https://github.com/${nameWithOwner}/releases/tag/${tag}`)
  } finally {
    await rm(work, { recursive: true, force: true })
  }
}

const isCli =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isCli) {
  const args = process.argv.slice(2)
  const unknown = args.find((arg) => arg !== '--dry-run')
  try {
    if (unknown) throw new Error(`Unbekannt: ${unknown}. Es gibt nur --dry-run.`)
    await release({
      root: fileURLToPath(new URL('..', import.meta.url)),
      isDryRun: args.includes('--dry-run'),
      env: process.env,
      log: (line) => console.info(line),
    })
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  }
}
