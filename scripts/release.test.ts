// Veröffentlichen ohne GitHub Actions: echtes Git mit einer Gegenstelle auf der Platte, echtes npm
// in einem kleinen Projekt, und ein nachgestelltes `gh`, das die Releases in einem Ordner führt.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { strToU8, zipSync } from 'fflate'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { release } from './release'

const NAME = 'beispiel-addin'
const XPI = `${NAME}-0.2.0.xpi`
const FAKE_GH = `#!/usr/bin/env node
const fs = require('node:fs')
const path = require('node:path')
const home = process.env.FAKE_GH
const [area, action, ...rest] = process.argv.slice(2)
const fail = (text) => { console.error(text); process.exit(1) }
if ((process.env.FAKE_GH_FAIL ?? '').split(',').includes(action)) fail('gh: ' + action + ' gescheitert')
const list = JSON.parse(fs.readFileSync(path.join(home, 'releases.json'), 'utf8'))
const option = (name) => rest[rest.indexOf(name) + 1]
if (area === 'repo') console.log(JSON.stringify({ nameWithOwner: 'jemand/${NAME}' }))
else if (action === 'list') console.log(JSON.stringify(list))
else if (action === 'download') {
  const tag = rest[0].startsWith('--') ? list.at(-1).tagName : rest[0]
  const file = option('--pattern')
  const from = path.join(home, tag, file)
  if (!fs.existsSync(from)) fail('no assets match the file pattern')
  fs.copyFileSync(from, path.join(option('--dir'), file))
} else if (action === 'create') {
  const [tag, ...files] = rest.slice(0, rest.indexOf('--title'))
  fs.mkdirSync(path.join(home, tag))
  for (const file of files) fs.copyFileSync(file, path.join(home, tag, path.basename(file)))
  if (process.env.FAKE_GH_DAMAGE) fs.appendFileSync(path.join(home, tag, '${XPI}'), 'x')
  fs.copyFileSync(option('--notes-file'), path.join(home, tag, 'notiz.md'))
  fs.writeFileSync(path.join(home, 'releases.json'), JSON.stringify([...list, { tagName: tag, isDraft: false }]))
} else fail('unbekannt: ' + process.argv.slice(2).join(' '))
`

let base: string
let root: string
let github: string
let env: NodeJS.ProcessEnv

const git = (...args: string[]) =>
  execFileSync('git', args, { cwd: root, env, encoding: 'utf8' }).trim()
const write = (file: string, content: string | Uint8Array) => {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
  fs.writeFileSync(path.join(root, file), content)
}
const commit = () => {
  git('add', '.')
  git('commit', '-q', '-m', 'Stand')
}
const push = () => git('push', '-q', 'origin', 'main')
const xpi = (version: string) =>
  zipSync({
    'manifest.json': strToU8(
      JSON.stringify({ version, browser_specific_settings: { gecko: { id: 'beispiel@example' } } }),
    ),
  })
/** Ein Release, das schon auf GitHub steht */
const published = (version: string) => {
  const dir = path.join(github, `v${version}`)
  fs.mkdirSync(dir)
  const updates = { addons: { 'beispiel@example': { updates: [{ version }] } } }
  fs.writeFileSync(path.join(dir, 'updates.json'), JSON.stringify(updates))
  fs.writeFileSync(
    path.join(github, 'releases.json'),
    JSON.stringify([{ tagName: `v${version}`, isDraft: false }]),
  )
}
const releases = () =>
  JSON.parse(fs.readFileSync(path.join(github, 'releases.json'), 'utf8')).map(
    ({ tagName }: { tagName: string }) => tagName,
  )
const asset = (file: string) => fs.readFileSync(path.join(github, 'v0.2.0', file))
const remoteTag = () => git('ls-remote', 'origin', 'refs/tags/v0.2.0').split('\t')[0]
/** Welche Prüfungen liefen, und in welchem Ordner */
const checks = () =>
  fs.existsSync(path.join(base, 'lief.txt'))
    ? fs.readFileSync(path.join(base, 'lief.txt'), 'utf8').trim().split('\n')
    : []
const run = (options: { isDryRun?: boolean; env?: NodeJS.ProcessEnv } = {}) =>
  release({ root, isDryRun: options.isDryRun ?? false, env: { ...env, ...options.env }, log() {} })
/** Der Versuch scheitert mit diesem Grund, und nichts ist nach aussen gegangen */
async function refuses(reason: string | RegExp, options = {}): Promise<void> {
  const before = releases()
  await expect(run(options)).rejects.toThrow(reason)
  expect(releases()).toEqual(before)
}

beforeEach(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'release-test-'))
  root = path.join(base, 'projekt')
  github = path.join(base, 'github')
  const bin = path.join(base, 'bin')
  for (const dir of [root, github, bin]) fs.mkdirSync(dir)
  fs.writeFileSync(path.join(bin, 'gh'), FAKE_GH, { mode: 0o755 })
  fs.writeFileSync(path.join(github, 'releases.json'), '[]')
  env = {
    ...process.env,
    PATH: `${bin}${path.delimiter}${process.env.PATH}`,
    FAKE_GH: github,
    CHECK_LOG: path.join(base, 'lief.txt'),
    GIT_CONFIG_GLOBAL: os.devNull,
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.com',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.com',
  }
  const check = (name: string) => `node check.cjs ${name}`
  const pkg = {
    name: NAME,
    version: '0.2.0',
    scripts: {
      lint: check('lint'),
      test: check('test'),
      'test:browser': check('test:browser'),
      'pack-xpi': 'node pack.cjs',
    },
  }
  write('package.json', JSON.stringify(pkg))
  write(
    'package-lock.json',
    JSON.stringify({
      name: NAME,
      version: '0.2.0',
      lockfileVersion: 3,
      packages: { '': { name: NAME, version: '0.2.0' } },
    }),
  )
  write(
    'check.cjs',
    `const name = process.argv[2]
     require('node:fs').appendFileSync(process.env.CHECK_LOG, name + ' ' + process.cwd() + '\\n')
     if (process.env.CHECK_FAILS === name) process.exit(1)`,
  )
  write(
    'pack.cjs',
    `require('node:fs').mkdirSync('artifacts')
     require('node:fs').copyFileSync('fertig.xpi', 'artifacts/${XPI}')`,
  )
  write('fertig.xpi', xpi('0.2.0'))
  write('.gitignore', 'artifacts/\nnode_modules/\n')
  write('src/changelog.json', JSON.stringify([{ version: '0.2.0', changes: ['Neues', 'Mehr'] }]))
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', path.join(base, 'fern.git')], { env })
  git('init', '-q', '-b', 'main')
  git('remote', 'add', 'origin', path.join(base, 'fern.git'))
  commit()
  push()
})
afterEach(() => fs.rmSync(base, { recursive: true, force: true }))

describe('Veröffentlichen ohne GitHub Actions', () => {
  it('prüft und packt in einem frischen Klon, setzt den Tag und legt das Release an', async () => {
    published('0.1.0')

    await run()

    expect(checks().map((line) => line.split(' ')[0])).toEqual(['lint', 'test', 'test:browser'])
    for (const line of checks()) expect(line).not.toContain(root)
    expect(remoteTag()).toBe(git('rev-parse', 'HEAD'))
    expect(releases()).toEqual(['v0.1.0', 'v0.2.0'])
    expect(asset('notiz.md').toString()).toBe('- Neues\n- Mehr\n')
    expect(
      JSON.parse(asset('updates.json').toString()).addons['beispiel@example'].updates,
    ).toMatchObject([
      { version: '0.1.0' },
      {
        version: '0.2.0',
        update_link: `https://github.com/jemand/${NAME}/releases/download/v0.2.0/${XPI}`,
        update_hash: `sha256:${createHash('sha256').update(asset(XPI)).digest('hex')}`,
      },
    ])
  })

  it('geht auch beim ersten Release, ohne Vorgänger', async () => {
    await run()
    expect(
      JSON.parse(asset('updates.json').toString()).addons['beispiel@example'].updates,
    ).toHaveLength(1)
  })

  it('lässt im Trockenlauf alles bereit liegen und veröffentlicht nichts', async () => {
    published('0.1.0')

    await run({ isDryRun: true })

    expect(fs.readdirSync(path.join(root, 'artifacts/release-0.2.0')).toSorted()).toEqual([
      XPI,
      'notes.md',
      'updates.json',
    ])
    expect(remoteTag()).toBe('')
    expect(releases()).toEqual(['v0.1.0'])
  })

  it('räumt den Klon wieder weg, auch wenn eine Prüfung scheitert', async () => {
    await refuses('npm run test', { env: { CHECK_FAILS: 'test' } })
    const clone = checks()[0]?.split(' ')[1] ?? ''
    expect(clone).not.toBe('')
    expect(fs.existsSync(clone)).toBe(false)
    expect(remoteTag()).toBe('')
  })
})

describe('Was das Veröffentlichen aufhält', () => {
  it('nicht Committetes', async () => {
    write('neu.txt', 'neu')
    await refuses('nicht committet')
    expect(checks()).toEqual([])
  })

  it('nicht Gepushtes', async () => {
    write('neu.txt', 'neu')
    commit()
    await refuses('nicht auf GitHub')
  })

  it('ein anderer Branch', async () => {
    git('switch', '-q', '-c', 'versuch')
    await refuses('main')
  })

  it('eine Version, die schon veröffentlicht ist', async () => {
    published('0.2.0')
    await refuses('0.2.0 ist schon veröffentlicht')
  })

  it('eine Version, die nicht neuer ist als die letzte', async () => {
    published('0.10.0')
    await refuses('nicht neuer als 0.10.0')
  })

  it('ein Tag, der auf einem anderen Commit steht', async () => {
    git('push', '-q', 'origin', 'HEAD:refs/tags/v0.2.0')
    write('neu.txt', 'neu')
    commit()
    push()
    await refuses('anderen Commit')
  })

  it('ein fehlender Eintrag im Change-Log', async () => {
    write('src/changelog.json', '[]')
    commit()
    push()
    await refuses('keinen Eintrag für 0.2.0')
    expect(checks()).toEqual([])
  })

  it('eine .xpi mit anderer Version', async () => {
    write('fertig.xpi', xpi('0.1.9'))
    commit()
    push()
    await refuses('0.1.9')
    expect(remoteTag()).toBe('')
  })

  it('ein updates.json, das sich nicht holen lässt: Sonst fehlten die alten Einträge', async () => {
    published('0.1.0')
    await refuses('updates.json', { env: { FAKE_GH_FAIL: 'download' } })
    expect(remoteTag()).toBe('')
  })
})

describe('Wenn GitHub beim Veröffentlichen versagt', () => {
  it('lässt sich der Lauf wiederholen, obwohl der Tag schon steht', async () => {
    await refuses('Nochmals ausführen', { env: { FAKE_GH_FAIL: 'create' } })
    expect(remoteTag()).toBe(git('rev-parse', 'HEAD'))

    await run()

    expect(releases()).toEqual(['v0.2.0'])
  })

  it('meldet es, wenn die hochgeladene .xpi nicht zur Prüfsumme passt', async () => {
    await expect(run({ env: { FAKE_GH_DAMAGE: '1' } })).rejects.toThrow('Prüfsumme')
  })
})
