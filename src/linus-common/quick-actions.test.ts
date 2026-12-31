import { describe, expect, it } from 'vitest'
import {
  cleanQuickActionName,
  folderPlaces,
  folderRows,
  namesake,
  nextAccountId,
  type QuickActionFolder,
  quickActionNameProblem,
  sameFolderIn,
  suggestedColor,
} from './quick-actions'

const FOLDERS: QuickActionFolder[] = [
  {
    path: '/INBOX',
    name: 'Posteingang',
    folders: [
      {
        path: '/INBOX/Rechnungen',
        name: 'Rechnungen',
        folders: [{ path: '/INBOX/Rechnungen/2026', name: '2026' }],
      },
      { path: '/INBOX/K&APw-ndigungen', name: 'Kündigungen' },
    ],
  },
  { path: '/Archiv', name: 'Archiv' },
]

describe('Name einer Quick Action', () => {
  const others = [
    { id: 'a', name: 'Belege', accountId: 'account1' },
    { id: 'b', name: 'Übrig', accountId: 'account2' },
  ]
  const problemOf = (name: string, own: { id?: string; accountId?: string } = {}) =>
    quickActionNameProblem({ accountId: 'account1', ...own, name }, others)

  it('ist im selben Konto einmalig, ohne Rücksicht auf Gross und Klein und auf Ränder', () => {
    expect(problemOf('Rechnungen')).toBeNull()
    expect(problemOf(' bELEGE ')).toBe('nameTaken')
    // Zusammengesetzte Umlaute sehen gleich aus und gelten als gleich
    expect(problemOf('u\u0308brig', { accountId: 'account2' })).toBe('nameTaken')
    expect(problemOf('Ubrig', { accountId: 'account2' })).toBeNull()
  })

  it('gilt auch mit mehr Leerraum als derselbe: So wird er gespeichert', () => {
    const spaced = [{ id: 'a', name: 'Offene Rechnungen', accountId: 'account1' }]
    const own = { accountId: 'account1' }
    expect(quickActionNameProblem({ ...own, name: 'Offene  Rechnungen' }, spaced)).toBe('nameTaken')
    expect(quickActionNameProblem({ ...own, name: 'offene\trechnungen' }, spaced)).toBe('nameTaken')
    expect(namesake({ accountId: 'account2', name: ' Offene   Rechnungen' }, spaced)?.id).toBe('a')
    expect(problemOf('\t \n')).toBe('nameMissing')
    expect(problemOf(`x${' '.repeat(40)}y`)).toBeNull()
    expect(cleanQuickActionName(' Neu\tund \n alt ')).toBe('Neu und alt')
  })

  it('darf in einem anderen Konto vorkommen und stört sich nicht an sich selbst', () => {
    expect(problemOf('Belege', { accountId: 'account2' })).toBeNull()
    expect(problemOf('belege', { id: 'a' })).toBeNull()
  })

  it('braucht mindestens ein sichtbares und höchstens 30 Zeichen; ein Emoji zählt als eines', () => {
    expect(problemOf('  ')).toBe('nameMissing')
    expect(problemOf('🎉'.repeat(30))).toBeNull()
    expect(problemOf(`  ${'x'.repeat(30)}  `)).toBeNull()
    expect(problemOf('x'.repeat(31))).toBe('nameTooLong')
  })
})

describe('Ordnerbaum eines Kontos', () => {
  const rows = (open: string[], query = '') =>
    folderRows(FOLDERS, new Set(open), query).map(({ name, level }) => `${level} ${name}`)

  it('nennt zu jedem Pfad die Namen bis dorthin', () => {
    const places = folderPlaces(FOLDERS)
    expect(places.get('/INBOX/Rechnungen/2026')).toEqual({
      names: ['Posteingang', 'Rechnungen', '2026'],
      parents: ['/INBOX', '/INBOX/Rechnungen'],
    })
    expect(places.has('/Fehlt')).toBe(false)
  })

  it('zeigt nur, was aufgeklappt ist', () => {
    expect(rows([])).toEqual(['1 Posteingang', '1 Archiv'])
    expect(rows(['/INBOX'])).toEqual(['1 Posteingang', '2 Rechnungen', '2 Kündigungen', '1 Archiv'])
    expect(rows(['/INBOX/Rechnungen'])).toEqual(['1 Posteingang', '1 Archiv'])
  })

  it('zeigt bei einer Suche die Treffer samt den Ordnern darüber, auch ohne Umlaut getippt', () => {
    expect(rows([], 'kundig')).toEqual(['1 Posteingang', '2 Kündigungen'])
    expect(rows([], ' 2026 ')).toEqual(['1 Posteingang', '2 Rechnungen', '3 2026'])
    expect(rows([], 'gibt es nicht')).toEqual([])
  })

  it('sagt Vorleseprogrammen Platz und Anzahl unter den Geschwistern, die zu sehen sind', () => {
    expect(folderRows(FOLDERS, new Set(['/INBOX']), '')[2]).toMatchObject({
      path: '/INBOX/K&APw-ndigungen',
      position: 2,
      size: 2,
      isOpen: null,
    })
    expect(folderRows(FOLDERS, new Set(), 'kundig')[1]).toMatchObject({ position: 1, size: 1 })
    expect(folderRows(FOLDERS, new Set(), '')[0]).toMatchObject({ isOpen: false })
  })
})

describe('Kopie in ein anderes Konto', () => {
  const LOCAL: QuickActionFolder[] = [
    {
      path: '/Inbox',
      name: 'Posteingang',
      folders: [
        { path: '/Inbox/Kündigungen', name: 'Kündigungen' },
        { path: '/Inbox/Rechnungen', name: 'Belege' },
      ],
    },
    { path: '/Archiv', name: 'Ablage' },
  ]
  const accounts = [
    { id: 'office', name: 'Büro', folders: FOLDERS },
    { id: 'club', name: 'Verein', folders: [] },
    { id: 'local', name: 'Lokale Ordner', folders: LOCAL },
  ]
  const found = (folderPath: string, targetId: string, accountId = 'office') =>
    sameFolderIn(targetId, { accountId, folderPath }, accounts)

  it('schlägt das nächste andere Konto vor, nach dem letzten wieder das erste', () => {
    expect(nextAccountId('office', accounts)).toBe('club')
    expect(nextAccountId('local', accounts)).toBe('office')
  })

  it('bleibt beim selben Konto, wenn es kein anderes gibt', () => {
    expect(nextAccountId('office', accounts.slice(0, 1))).toBe('office')
    expect(nextAccountId('office', [])).toBe('office')
  })

  it('findet den Ordner mit gleichem Pfad, auch wenn er anders heisst', () => {
    expect(found('/Archiv', 'local')).toBe('/Archiv')
    expect(found('/INBOX/Rechnungen/2026', 'office')).toBe('/INBOX/Rechnungen/2026')
  })

  it('findet ihn auch, wenn das andere Konto denselben Pfad anders schreibt', () => {
    expect(found('/INBOX', 'local')).toBe('/Inbox')
    expect(found('/INBOX/K&APw-ndigungen', 'local')).toBe('/Inbox/Kündigungen')
    expect(found('/Inbox/Kündigungen', 'office', 'local')).toBe('/INBOX/K&APw-ndigungen')
  })

  it('findet nichts, wo es den Ordner nicht gibt', () => {
    expect(found('/INBOX/Rechnungen', 'local')).toBeUndefined()
    expect(found('/Archiv', 'club')).toBeUndefined()
    expect(found('/Archiv', 'weg')).toBeUndefined()
  })

  it('geht bei einem fehlenden Zielordner oder Konto des Originals nur nach dem Pfad', () => {
    expect(found('/Weg', 'local')).toBeUndefined()
    expect(found('/Inbox', 'local')).toBe('/Inbox')
    expect(found('/Archiv', 'local', 'weg')).toBe('/Archiv')
  })
})

it('schlägt eine Farbe vor, die im Konto noch keine andere hat', () => {
  const used = (...colors: string[]) => colors.map((color) => ({ color, accountId: 'account1' }))
  const first = suggestedColor('account1', [])
  const second = suggestedColor('account1', used(first.toUpperCase()))
  expect(second).not.toBe(first)
  expect(suggestedColor('account2', used(first))).toBe(first)
})
