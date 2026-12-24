import { describe, expect, it } from 'vitest'
import changelog from '../src/changelog.json'
import { parseChangelog, releasesToChangelog } from '../src/core/changelog/changelog'
import { releaseNotes } from './release-notes'

describe('Notiz eines Release', () => {
  it('führt jede Neuerung als eigene Zeile mit «- »', () => {
    const entries = [{ version: '1.2.0', changes: ['Erstes', 'Zweites\nmit Umbruch'] }]
    expect(releaseNotes(entries, '1.2.0')).toBe('- Erstes\n- Zweites mit Umbruch\n')
  })

  it('verlangt einen Eintrag mit Neuerungen', () => {
    expect(() => releaseNotes([], '1.2.0')).toThrow('keinen Eintrag für 1.2.0')
    expect(() => releaseNotes([{ version: '1.2.0', changes: [] }], '1.2.0')).toThrow('leer')
  })

  it('kommt für jede Version so in der Lasche «Change-Log» an, wie sie im Paket steht', () => {
    for (const entry of parseChangelog(changelog)) {
      const release = {
        tag_name: `v${entry.version}`,
        published_at: `${entry.date}T12:00:00Z`,
        body: releaseNotes(changelog, entry.version),
      }
      expect(releasesToChangelog([release])).toEqual([entry])
    }
  })
})
