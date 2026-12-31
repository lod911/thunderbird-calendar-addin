import { describe, expect, it } from 'vitest'
import { LINUS_MAIL_ID, LINUS_SEARCH_ID } from './addons'
import {
  blockedLast,
  byTitle,
  MENU_RECENT_SHOWN,
  menuGroups,
  parseRecentCommands,
  parseRunAnswer,
  parseSiblingCommands,
  withRecentCommand,
} from './commands'

interface Row {
  id: string
  title: string
  /** Fehlt: ein eigener Befehl */
  addon?: string
  isForTarget?: boolean
}

const groupsOf = (list: Row[], recent: string[] = []) =>
  menuGroups(list, {
    keyOf: (row) => row.id,
    titleOf: (row) => row.title,
    addonOf: (row) => row.addon ?? null,
    isForTarget: (row) => row.isForTarget === true,
    recent,
  }).map(({ kind, name, entries }) => [kind, name, entries.map((row) => row.id)])

describe('menuGroups: das Befehlsmenü ohne Suchwort', () => {
  const rows: Row[] = [
    { id: 'settings', title: 'Einstellungen …' },
    { id: 'search', title: 'Suche …', addon: 'Linus-Suche' },
    { id: 'delete', title: 'Löschen', isForTarget: true },
    { id: 'new', title: 'Neuer Termin' },
    { id: 'write', title: 'Verfassen', addon: 'Linus-Editor' },
    { id: 'edit', title: 'Bearbeiten', isForTarget: true },
    { id: 'direct', title: 'Direkt suchen …', addon: 'Linus-Suche' },
    { id: 'sync', title: 'Abgleichen' },
  ]

  it('zeigt erst die Befehle zum gewählten Eintrag, dann das eigene Add-in, dann die anderen', () => {
    expect(groupsOf(rows)).toEqual([
      ['target', '', ['edit', 'delete']],
      ['own', '', ['sync', 'settings', 'new']],
      ['sibling', 'Linus-Editor', ['write']],
      ['sibling', 'Linus-Suche', ['direct', 'search']],
    ])
  })

  it('stellt die zuletzt verwendeten aller Add-ins zuoberst, den jüngsten zuerst, jeden nur einmal', () => {
    expect(groupsOf(rows, ['search', 'new', 'delete'])).toEqual([
      ['recent', '', ['search', 'new', 'delete']],
      ['target', '', ['edit']],
      ['own', '', ['sync', 'settings']],
      ['sibling', 'Linus-Editor', ['write']],
      ['sibling', 'Linus-Suche', ['direct']],
    ])
  })

  it('lässt zuletzt verwendete weg, die es gerade nicht gibt, und leere Gruppen ebenso', () => {
    expect(groupsOf(rows.slice(0, 2), ['weg', 'search'])).toEqual([
      ['recent', '', ['search']],
      ['own', '', ['settings']],
    ])
    expect(groupsOf([])).toEqual([])
  })

  it(`zeigt höchstens ${MENU_RECENT_SHOWN} zuletzt verwendete`, () => {
    const many = Array.from({ length: 9 }, (_, index) => ({ id: `c${index}`, title: `C ${index}` }))
    const [recent, own] = groupsOf(
      many,
      many.map((row) => row.id),
    )
    expect(recent?.[2]).toHaveLength(MENU_RECENT_SHOWN)
    expect(own?.[2]).toHaveLength(9 - MENU_RECENT_SHOWN)
  })

  it('ordnet die anderen Add-ins nach dem Namen, gleich in welcher Reihenfolge sie antworten', () => {
    const list: Row[] = [
      { id: 's', title: 'S', addon: 'Linus-Suche' },
      { id: 'k', title: 'K', addon: 'Linus-Kalender' },
      { id: 'e', title: 'E', addon: 'Linus-Editor' },
      { id: 'k2', title: 'A', addon: 'Linus-Kalender' },
    ]
    expect(groupsOf(list)).toEqual([
      ['sibling', 'Linus-Editor', ['e']],
      ['sibling', 'Linus-Kalender', ['k2', 'k']],
      ['sibling', 'Linus-Suche', ['s']],
    ])
  })

  it('kommt ohne Angabe zum gewählten Eintrag aus', () => {
    const groups = menuGroups(rows, {
      keyOf: (row) => row.id,
      titleOf: (row) => row.title,
      addonOf: (row) => row.addon ?? null,
      recent: [],
    })
    expect(groups.map(({ kind }) => kind)).toEqual(['own', 'sibling', 'sibling'])
    expect(groups[0]?.entries).toHaveLength(5)
  })
})

describe('withRecentCommand, parseRecentCommands: was zuletzt verwendet wurde', () => {
  it('setzt den Befehl an den Anfang, ohne ihn doppelt zu führen', () => {
    expect(withRecentCommand(['a', 'b', 'c'], 'b')).toEqual(['b', 'a', 'c'])
    expect(withRecentCommand([], 'a')).toEqual(['a'])
  })

  it('behält nur die jüngsten', () => {
    const full = Array.from({ length: 30 }, (_, index) => `c${index}`)
    const next = withRecentCommand(full, 'neu')
    expect(next[0]).toBe('neu')
    expect(next.length).toBeLessThan(30)
    expect(withRecentCommand(['a', 'b', 'c'], 'neu', 2)).toEqual(['neu', 'a'])
  })

  it('liest nur eine Liste aus Texten und lässt Fremdes weg', () => {
    expect(parseRecentCommands(['a', 7, '', 'b', 'a', null])).toEqual(['a', 'b'])
    expect(parseRecentCommands('a')).toEqual([])
    expect(parseRecentCommands(undefined)).toEqual([])
    expect(parseRecentCommands(['x'.repeat(300), 'ok'])).toEqual(['ok'])
  })
})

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

describe('blockedLast: gesperrte Treffer der Suche', () => {
  it('stehen nach allen anderen, sonst bleibt die Reihenfolge', () => {
    const hits = ['belege!', 'offerten', 'familie!', 'rechnungen']
    expect(blockedLast(hits, (hit) => hit.endsWith('!'))).toEqual([
      'offerten',
      'rechnungen',
      'belege!',
      'familie!',
    ])
  })
})

describe('parseRunAnswer', () => {
  it('gilt nur bei einem ausdrücklichen Ja', () => {
    expect(parseRunAnswer({ ok: true })).toBe(true)
    expect(parseRunAnswer({ ok: 'ja' })).toBe(false)
    expect(parseRunAnswer(undefined)).toBe(false)
  })
})
