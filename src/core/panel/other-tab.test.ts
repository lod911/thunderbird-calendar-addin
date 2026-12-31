import { describe, expect, it } from 'vitest'
import { dueEntries, lapsedNotices, type TabState } from './other-tab'

const entry = (operation: string) => ({
  operation,
  text: `«${operation}» ist offen`,
  isSaving: false,
})
const state = (...operations: string[]): TabState => ({
  page: 'aufgaben',
  tab: 'tasks',
  begun: operations.map(entry),
})
const notice = (operation: string, page = 'aufgaben', isWaiting = false) => ({
  page,
  operation,
  isWaiting,
})

describe('Angefangenes in der anderen Lasche', () => {
  it('meldet jeden angefangenen Eintrag', () => {
    expect(dueEntries(state('a', 'b'), [], true)).toEqual([entry('a'), entry('b')])
  })

  it('meldet nichts doppelt', () => {
    expect(dueEntries(state('a', 'b'), [notice('a')], true)).toEqual([entry('b')])
  })

  it('meldet ungefragt nur, was schon erfragt ist und noch wartet', () => {
    const notices = [notice('a'), notice('b', 'aufgaben', true)]
    expect(dueEntries(state('a', 'b', 'c'), notices, false)).toEqual([entry('b')])
  })

  it('lässt eine Meldung verfallen, sobald ihr Eintrag gespeichert oder verworfen ist', () => {
    expect(lapsedNotices(state('b'), [notice('a'), notice('b')])).toEqual([notice('a')])
  })

  it('lässt alle Meldungen einer geschlossenen Seite verfallen, die einer anderen nicht', () => {
    const notices = [notice('a'), notice('b'), notice('c', 'zweite')]
    expect(lapsedNotices(state(), notices)).toEqual([notice('a'), notice('b')])
  })
})
