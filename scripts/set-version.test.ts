import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { setVersion } from './set-version'

let root: string
const json = async (path: string) =>
  JSON.parse(await readFile(join(root, path), 'utf8')) as Record<string, unknown>

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'set-version-'))
  await writeFile(
    join(root, 'package.json'),
    JSON.stringify({ name: 'x', version: '0.0.1', scripts: {} }),
  )
  await writeFile(
    join(root, 'package-lock.json'),
    JSON.stringify({
      name: 'x',
      version: '0.0.1',
      packages: {
        '': { name: 'x', version: '0.0.1' },
        'node_modules/y': { version: '9.9.9' },
      },
    }),
  )
  await writeFile(
    join(root, 'manifest.json'),
    JSON.stringify({ manifest_version: 3, version: '0.0.1' }),
  )
})

describe('setVersion', () => {
  it('setzt package.json, package-lock.json und Manifest auf dieselbe Version', async () => {
    await setVersion('0.1.0', root, 'manifest.json')

    expect((await json('package.json')).version).toBe('0.1.0')
    expect((await json('manifest.json')).version).toBe('0.1.0')
    const lock = (await json('package-lock.json')) as {
      version: string
      packages: Record<string, { version: string }>
    }
    expect(lock.version).toBe('0.1.0')
    expect(lock.packages['']?.version).toBe('0.1.0')
    expect(lock.packages['node_modules/y']?.version).toBe('9.9.9')
  })

  it('lehnt ungültige Versionsnummern ab und ändert nichts', async () => {
    await expect(setVersion('v1', root, 'manifest.json')).rejects.toThrow(/Version/)
    expect((await json('package.json')).version).toBe('0.0.1')
  })
})
