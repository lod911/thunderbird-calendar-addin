import { describe, expect, it } from 'vitest'
import { LINUS_MAIL_ID, LINUS_SEARCH_ID } from './addons'
import { byTitle, parseRunAnswer, parseSiblingCommands } from './commands'

describe('byTitle: das Befehlsmenü steht alphabetisch', () => {
  const sorted = (titles: string[]) => byTitle(titles, (title) => title)

  it('ordnet nach dem Titel, gleich von welchem Add-in er kommt', () => {
    expect(sorted(['Suche …', 'Neuer Termin', 'Direkt suchen …', 'Abgleichen'])).toEqual([
      'Abgleichen',
      'Direkt suchen …',
      'Neuer Termin',
      'Suche …',
    ])
  })

  it('zählt Gross und Klein und Umlaute nicht als eigene Buchstaben', () => {
    expect(sorted(['über', 'Zeit finden', 'abgleichen', 'Übersicht', 'Uhr'])).toEqual([
      'abgleichen',
      'über',
      'Übersicht',
      'Uhr',
      'Zeit finden',
    ])
  })

  it('ordnet Zahlen nach ihrem Wert und übergeht Satzzeichen am Anfang', () => {
    expect(sorted(['Ansicht 10', '«Zeit finden» öffnen', 'Ansicht 2'])).toEqual([
      'Ansicht 2',
      'Ansicht 10',
      '«Zeit finden» öffnen',
    ])
  })

  it('lässt die übergebene Liste, wie sie ist', () => {
    const list = ['b', 'a']
    byTitle(list, (title) => title)
    expect(list).toEqual(['b', 'a'])
  })
})

describe('parseSiblingCommands: was ein anderes Add-in nennt, wird geprüft', () => {
  it('nimmt Befehle mit Kennung und Titel und lässt Unbrauchbares weg', () => {
    const found = parseSiblingCommands(LINUS_SEARCH_ID, {
      name: 'Linus-Suche',
      commands: [
        { id: 'search', title: 'Suche …', hint: 'sucht', keys: 'Strg+F', keywords: ['finden'] },
        { id: 'search', title: 'doppelt' },
        { id: '', title: 'ohne Kennung' },
        { id: 'x', title: 'falscher Hinweis', hint: 7 },
        'kein Befehl',
      ],
    })
    expect(found).toEqual({
      addonId: LINUS_SEARCH_ID,
      name: 'Linus-Suche',
      commands: [
        { id: 'search', title: 'Suche …', hint: 'sucht', keys: 'Strg+F', keywords: ['finden'] },
      ],
    })
  })

  it('nennt das Add-in beim bekannten Namen, wenn es sich nicht selbst nennt', () => {
    const found = parseSiblingCommands(LINUS_MAIL_ID, { commands: [{ id: 'a', title: 'A' }] })
    expect(found?.name).toBe('Linus-Editor')
  })

  it('gibt nichts, wenn die Kennung kein Linus-Add-in ist oder kein Befehl bleibt', () => {
    expect(
      parseSiblingCommands('fremd@example', { commands: [{ id: 'a', title: 'A' }] }),
    ).toBeNull()
    expect(parseSiblingCommands(LINUS_MAIL_ID, { commands: [] })).toBeNull()
    expect(parseSiblingCommands(LINUS_MAIL_ID, undefined)).toBeNull()
  })
})

describe('parseRunAnswer', () => {
  it('gilt nur bei einem ausdrücklichen Ja', () => {
    expect(parseRunAnswer({ ok: true })).toBe(true)
    expect(parseRunAnswer({ ok: 'ja' })).toBe(false)
    expect(parseRunAnswer(undefined)).toBe(false)
  })
})
