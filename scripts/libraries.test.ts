import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import pkg from '../package.json'
import { readLibraries, sourceUrlOf } from './libraries'

const libraries = readLibraries(fileURLToPath(new URL('..', import.meta.url)))
const names = (list: { name: string }[]) => list.map(({ name }) => name)

describe('Verwendete Bibliotheken', () => {
  it('nennt jedes Paket aus package.json, getrennt nach Add-in und Werkzeug', () => {
    expect(names(libraries.bundled)).toEqual(expect.arrayContaining(Object.keys(pkg.dependencies)))
    expect(names(libraries.tools).toSorted()).toEqual(Object.keys(pkg.devDependencies).toSorted())
  })

  it('kennt zu jedem Paket Version, Lizenz, npm-Seite und Quellcode', () => {
    for (const library of [...libraries.bundled, ...libraries.tools]) {
      expect(library.version, library.name).toMatch(/^\d+\.\d+\.\d+/)
      expect(library.license, library.name).not.toBe('unbekannt')
      expect(library.npmUrl).toBe(`https://www.npmjs.com/package/${library.name}`)
      expect(library.sourceUrl, library.name).toMatch(/^https:\/\/github\.com\/[\w-]+\/[\w.-]+/)
    }
  })

  it.each([
    [{ url: 'git+https://github.com/preactjs/preact.git' }, 'https://github.com/preactjs/preact'],
    ['https://github.com/101arrowz/fflate', 'https://github.com/101arrowz/fflate'],
    ['github:a/b', 'https://github.com/a/b'],
    ['a/b', 'https://github.com/a/b'],
    [{ url: 'git+ssh://git@github.com/a/b.git' }, 'https://github.com/a/b'],
    ['git@github.com:a/b.git', 'https://github.com/a/b'],
    [
      { url: 'https://github.com/vitejs/vite.git', directory: 'packages/vite' },
      'https://github.com/vitejs/vite/tree/HEAD/packages/vite',
    ],
    ['file:../lokal', null],
    [undefined, null],
  ])('macht aus %j die Webadresse %s', (repository, url) => {
    expect(sourceUrlOf(repository)).toBe(url)
  })
})
