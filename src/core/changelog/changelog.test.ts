import { describe, expect, it } from 'vitest'
import pkg from '../../../package.json'
import changelog from '../../changelog.json'
import {
  compareVersions,
  entriesAfter,
  entriesUpTo,
  parseChangelog,
  releasesToChangelog,
} from './changelog'

const entry = (version: string) => ({ version, date: '2026-01-31', changes: ['Neu'] })
const versions = (entries: { version: string }[]) => entries.map(({ version }) => version)

describe('Change-Log', () => {
  it('beschreibt zuoberst die Version aus package.json', () => {
    const entries = parseChangelog(changelog)
    expect(entries[0]?.version).toBe(pkg.version)
    expect(entries.every(({ changes }) => changes.length > 0)).toBe(true)
    expect(new Set(versions(entries)).size).toBe(entries.length)
  })

  it('vergleicht Versionen als Zahlen, nicht als Text', () => {
    expect(compareVersions('2.10.0', '2.9.1')).toBeGreaterThan(0)
    expect(compareVersions('2.1', '2.1.1')).toBeLessThan(0)
    expect(compareVersions('2.1', '2.1.0')).toBe(0)
  })

  it('trennt bei der installierten Version', () => {
    const entries = parseChangelog(['2.9.0', '2.10.0', '3.0.0'].map(entry))
    expect(versions(entriesUpTo(entries, '2.10.0'))).toEqual(['2.10.0', '2.9.0'])
    expect(versions(entriesAfter(entries, '2.10.0'))).toEqual(['3.0.0'])
  })

  it.each([
    ['kein Array', { version: '1.0.0' }],
    ['Version ist keine Zahl', [{ ...entry('neu') }]],
    ['Datum fehlt', [{ version: '1.0.0', changes: [] }]],
    ['Änderung ist kein Text', [{ ...entry('1.0.0'), changes: [{ html: '<b>' }] }]],
    ['leerer Eintrag', [null]],
  ])('weist fremde Daten ab: %s', (_, value) => {
    expect(() => parseChangelog(value)).toThrow('Change-Log')
  })
})

describe('Releases von GitHub', () => {
  const release = (tag_name: string, extra: object = {}) => ({
    tag_name,
    published_at: '2027-01-15T08:30:00Z',
    body: '- Erstes\r\n- Zweites\n\nFreier Text\n* Drittes ',
    ...extra,
  })

  it('werden zum Change-Log: Version aus dem Tag, Neuerungen aus den Aufzählungspunkten', () => {
    const entries = releasesToChangelog([release('v2.3.0')])
    expect(entries).toEqual([
      { version: '2.3.0', date: '2027-01-15', changes: ['Erstes', 'Zweites', 'Drittes'] },
    ])
    expect(parseChangelog(entries)).toEqual(entries)
  })

  it('lassen Entwürfe, Vorabversionen und Unlesbares weg', () => {
    const releases = [
      release('v2.4.0', { draft: true }),
      release('v2.3.1', { prerelease: true }),
      release('nightly'),
      release('v2.3.0', { published_at: null }),
      null,
      release('v2.2.2', { body: null }),
    ]
    expect(releasesToChangelog(releases)).toEqual([
      { version: '2.2.2', date: '2027-01-15', changes: [] },
    ])
  })

  it('weisen ab, was keine Liste ist', () => {
    expect(() => releasesToChangelog({ message: 'API rate limit exceeded' })).toThrow('Releases')
  })
})
