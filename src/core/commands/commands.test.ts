import { describe, expect, it } from 'vitest'
import { calendar, item } from '../../../tests/support/items'
import { alphabetical } from '../../../tests/support/order'
import { t } from '../../../tests/support/texts'
import type { DraftContext } from '../panel/draft'
import type { RecentQuick } from '../quick/quick'
import { DEFAULT_SETTINGS } from '../settings/settings'
import {
  type CommandTarget,
  commandGroups,
  commandList,
  commandTargetLabel,
  matchingCommands,
  menuOrder,
  recentKey,
} from './commands'
import { siblingCommandList } from './conversation'

const at = (day: number, hour = 0, minute = 0) => new Date(2027, 0, day, hour, minute).getTime()
const work = calendar({ id: 'work', name: 'Arbeit' })
const home = calendar({ id: 'home', name: 'Privat' })
const locked = calendar({ id: 'locked', name: 'Feiertage', isReadOnly: true })
const context = (
  calendars = [work, home, locked],
  settings: Partial<DraftContext['settings']> = {},
): DraftContext => ({
  settings: { ...DEFAULT_SETTINGS, ...settings },
  calendars,
  // Mittwoch, 6. Januar 2027
  nowMs: at(6, 15),
})
const NONE: CommandTarget = { kind: 'none' }
const GENERAL = [
  'Neuer Termin …',
  'Neue Aufgabe …',
  'Gehe zu: Planen',
  'Gehe zu: Zeit finden',
  'Gehe zu: Heute',
  'Linus-Aufgaben öffnen',
  'Mit Server synchronisieren',
  'Einstellungen …',
]
const MAIL = ['Antworten', 'Allen antworten', 'Weiterleiten', 'Spam', 'Löschen']
const labels = (target: CommandTarget, draftContext = context()) =>
  commandList(target, draftContext, t).map((command) => command.label)
const task = item({
  id: 't1',
  type: 'task',
  title: 'Offerte prüfen',
  calendarId: 'work',
  startMs: at(7, 9),
  endMs: at(7, 9, 30),
})

describe('Worauf das Befehlsmenü wirkt (V167)', () => {
  it('nennt die Mail, den Eintrag oder «Nichts gewählt»', () => {
    expect(commandTargetLabel({ kind: 'mail', subject: 'Offerte Umbau', recents: [] }, t)).toBe(
      'Mail: Offerte Umbau',
    )
    expect(commandTargetLabel({ kind: 'item', item: task }, t)).toBe('Aufgabe: Offerte prüfen')
    expect(
      commandTargetLabel({ kind: 'item', item: { ...task, type: 'event', title: 'Sitzung' } }, t),
    ).toBe('Termin: Sitzung')
    expect(commandTargetLabel(NONE, t)).toBe('Nichts gewählt')
    expect(commandTargetLabel({ kind: 'none', mailCount: 0 }, t)).toBe('Nichts gewählt')
    expect(commandTargetLabel({ kind: 'none', mailCount: 1 }, t)).toBe('1 Mail markiert')
    expect(commandTargetLabel({ kind: 'none', mailCount: 3 }, t)).toBe('3 Mails markiert')
    expect(commandTargetLabel({ kind: 'mail', subject: ' ', recents: [] }, t)).toBe(
      'Mail: (ohne Betreff)',
    )
  })
})

describe('Befehle (V168)', () => {
  it('bietet ohne Wahl nur die allgemeinen Befehle', () => {
    expect(labels(NONE)).toEqual(GENERAL)
  })

  it('bietet zur Mail die Schnellaktionen, «Zuletzt verwendet» und die zwei Wege mit Feld', () => {
    const recent: RecentQuick = { type: 'event', rule: 'days2', minute: 600, calendarId: 'home' }
    const list = commandList(
      { kind: 'mail', subject: 'Offerte Umbau', recents: [recent] },
      context(),
      t,
    )

    expect(list.map(({ label, hint }) => [label, hint])).toEqual([
      ['Aufgabe: nächster Tag, 08:00', 'sofort'],
      ['Aufgabe: Freitag, 08:00', 'sofort'],
      ['Aufgabe: nächste Woche, 08:00', 'sofort'],
      ['Termin: in 2 Tagen, 10:00 · Privat', 'sofort'],
      ['Aufgabe aus dieser Mail …', 'mit Feld'],
      ['Termin aus dieser Mail …', 'mit Feld'],
      ...MAIL.map((label) => [label, 'Mail']),
      ...GENERAL.map((label) => [label, '']),
    ])
    expect(list[6]?.run).toEqual({ kind: 'mailAction', action: 'reply' })
    expect(
      list.slice(6, 11).map(({ run }) => (run.kind === 'mailAction' ? run.action : '')),
    ).toEqual(['reply', 'replyAll', 'forward', 'junk', 'delete'])
    expect(list.find(({ label }) => label === 'Mit Server synchronisieren')?.run).toEqual({
      kind: 'sync',
    })
    expect(list[1]?.run).toEqual({
      kind: 'quick',
      action: { type: 'task', rule: 'friday', minute: 480, calendarId: null },
    })
    expect(list[3]?.run).toEqual({ kind: 'quick', action: recent })
    expect(list[5]?.run).toEqual({ kind: 'fromMail', type: 'event' })
  })

  it('lässt zur Mail weg, wofür es keinen beschreibbaren Kalender gibt', () => {
    const eventsOnly = calendar({ id: 'events', supportsTasks: false })

    expect(
      labels({ kind: 'mail', subject: 'Offerte', recents: [] }, context([eventsOnly])),
    ).toEqual(['Termin aus dieser Mail …', ...MAIL, ...GENERAL])
  })

  it('findet die Befehle zur Mail auch mit ungefährer Eingabe', () => {
    const list = commandList({ kind: 'mail', subject: 'Offerte', recents: [] }, context(), t)
    const found = (query: string) => matchingCommands(list, query).map(({ label }) => label)

    expect(found('antw')).toEqual(['Antworten', 'Allen antworten'])
    expect(found('weitrl')).toEqual(['Weiterleiten'])
    expect(found('losch')).toEqual(['Löschen'])
    expect(found('sync')).toEqual(['Mit Server synchronisieren'])
  })

  it('bietet zur Aufgabe Abhaken, Verschieben mit Uhrzeit, Bearbeiten, Umwandeln und andere Kalender', () => {
    const list = commandList({ kind: 'item', item: task }, context(), t)

    expect(list.map(({ label, hint }) => [label, hint])).toEqual([
      ['Erledigt', 'Aufgabe'],
      ['Verschieben: nächster Tag, 08:00', ''],
      ['Verschieben: in 3 Tagen, 08:00', ''],
      ['Verschieben: nächste Woche, 08:00', ''],
      ['Bearbeiten …', ''],
      ['Duplizieren …', ''],
      ['In Termin umwandeln', ''],
      ['In Kalender «Privat» verschieben', ''],
      ['Löschen', ''],
      ...GENERAL.map((label) => [label, '']),
    ])
    expect(list[0]?.run).toEqual({ kind: 'item', command: { id: 'toggle' } })
    expect(list[2]?.run).toEqual({ kind: 'item', command: { id: 'shift', key: 'three' } })
    expect(list[5]?.run).toEqual({ kind: 'item', command: { id: 'duplicate' } })
    expect(list[6]?.run).toEqual({ kind: 'item', command: { id: 'convert', type: 'event' } })
    expect(list[7]?.run).toEqual({ kind: 'moveCalendar', calendarId: 'home' })
    expect(list[8]?.run).toEqual({ kind: 'item', command: { id: 'delete' } })
  })

  it('nennt eine erledigte Aufgabe «Wieder offen» und einen Termin ohne Abhaken', () => {
    expect(labels({ kind: 'item', item: { ...task, isCompleted: true } })[0]).toBe('Wieder offen')
    const event = item({ type: 'event', title: 'Sitzung', calendarId: 'home' })

    expect(labels({ kind: 'item', item: event }).slice(0, 8)).toEqual([
      'Verschieben: nächster Tag, 08:00',
      'Verschieben: in 3 Tagen, 08:00',
      'Verschieben: nächste Woche, 08:00',
      'Bearbeiten …',
      'Duplizieren …',
      'In Aufgabe umwandeln',
      'In Kalender «Arbeit» verschieben',
      'Löschen',
    ])
  })

  it('verschiebt Ganztägiges ohne Uhrzeit', () => {
    const allDay = item({ type: 'event', isAllDay: true, startMs: at(7), endMs: at(8) })

    expect(labels({ kind: 'item', item: allDay })[0]).toBe('Verschieben: nächster Tag')
  })

  it('bietet andere Kalender nur, wenn sie die Art fassen', () => {
    const eventsOnly = calendar({ id: 'events', name: 'Termine', supportsTasks: false })
    const list = labels({ kind: 'item', item: task }, context([work, eventsOnly]))

    expect(list).not.toContain('In Kalender «Termine» verschieben')
    expect(list).toContain('In Termin umwandeln')
  })

  it('bietet zu einem schreibgeschützten Eintrag nur «Anzeigen …»', () => {
    const list = commandList({ kind: 'item', item: { ...task, isReadOnly: true } }, context(), t)

    expect(list.map((command) => command.label)).toEqual(['Anzeigen …', ...GENERAL])
    expect(list[0]?.run).toEqual({ kind: 'item', command: { id: 'edit' } })
  })

  it('gibt jedem Befehl eine eigene Kennung', () => {
    const recent: RecentQuick = { type: 'task', rule: 'days2', minute: 600, calendarId: 'home' }
    const ids = [
      ...commandList({ kind: 'mail', subject: 'x', recents: [recent] }, context(), t),
      ...commandList({ kind: 'item', item: task }, context(), t),
    ].map((command) => command.id)

    expect(new Set(ids).size).toBe(ids.length - GENERAL.length)
  })
})

describe('«Linus-Aufgaben öffnen» im Kalender-Tab und im Fenster bei der Mail (K12.10)', () => {
  it('steht bei den allgemeinen Befehlen und holt den Tab «Linus-Aufgaben» nach vorn', () => {
    const command = commandList(NONE, context(), t).find(
      (candidate) => candidate.label === 'Linus-Aufgaben öffnen',
    )

    expect(command).toMatchObject({ id: 'open-tasks', run: { kind: 'openTab', tab: 'tasks' } })
  })

  it('fehlt im Tab «Linus-Aufgaben» selbst', () => {
    expect(
      commandList(NONE, context(), t, 'tasks').map((candidate) => candidate.label),
    ).not.toContain('Linus-Aufgaben öffnen')
  })

  it('findet sich mit «aufgaben öffnen»', () => {
    expect(
      matchingCommands(commandList(NONE, context(), t), 'aufgaben öffnen').map(
        (candidate) => candidate.label,
      ),
    ).toEqual(['Linus-Aufgaben öffnen'])
  })
})

describe('Befehle im Tab «Linus-Aufgaben» (K12.9)', () => {
  const TABLE = [
    'Neue Aufgabe …',
    'Linus-Kalender öffnen',
    'Spalten Anzeige anpassen …',
    'Ansicht zurücksetzen',
    'Nur Filter zurücksetzen',
    'Nur Gruppierung und Sortierung zurücksetzen',
    'Aktualisieren',
    'Einstellungen …',
  ]
  const inTasks = (target: CommandTarget) => commandList(target, context(), t, 'tasks')

  it('bietet ohne Wahl, was die Tabelle betrifft, und nichts aus den Bereichen des Kalender-Tabs', () => {
    expect(inTasks(NONE).map((command) => command.label)).toEqual(TABLE)
  })

  it('sagt mit jedem Befehl, was zu tun ist', () => {
    expect(inTasks(NONE).map((command) => command.run)).toEqual([
      { kind: 'new', type: 'task' },
      { kind: 'openTab', tab: 'calendar' },
      { kind: 'table', action: 'columns' },
      { kind: 'table', action: 'resetView' },
      { kind: 'table', action: 'resetFilters' },
      { kind: 'table', action: 'resetOrder' },
      { kind: 'table', action: 'refresh' },
      { kind: 'settings' },
    ])
  })

  it('bietet zur Aufgabe mit Termin «Im Kalender zeigen», nach «Duplizieren …»', () => {
    const list = inTasks({ kind: 'item', item: task })
    const labels = list.map((command) => command.label)

    expect(
      labels.slice(labels.indexOf('Bearbeiten …'), labels.indexOf('Bearbeiten …') + 3),
    ).toEqual(['Bearbeiten …', 'Duplizieren …', 'Im Kalender zeigen'])
    expect(list.find((command) => command.label === 'Im Kalender zeigen')?.run).toEqual({
      kind: 'item',
      command: { id: 'showInCalendar' },
    })
    expect(labels.slice(-TABLE.length)).toEqual(TABLE)
  })

  it('lässt «Im Kalender zeigen» weg, wenn die Aufgabe keinen Termin hat', () => {
    const loose = { ...task, startMs: null, endMs: null }

    expect(inTasks({ kind: 'item', item: loose }).map((command) => command.label)).not.toContain(
      'Im Kalender zeigen',
    )
  })

  it('bietet es auch zu einer Aufgabe, die sich nicht ändern lässt', () => {
    const list = inTasks({ kind: 'item', item: { ...task, isReadOnly: true } })

    expect(list.map((command) => command.label)).toEqual([
      'Anzeigen …',
      'Im Kalender zeigen',
      ...TABLE,
    ])
  })

  it('bietet es im Kalender-Tab nicht an', () => {
    expect(labels({ kind: 'item', item: task })).not.toContain('Im Kalender zeigen')
  })

  it('gibt jedem Befehl eine eigene Kennung', () => {
    const ids = inTasks({ kind: 'item', item: task }).map((command) => command.id)

    expect(new Set(ids).size).toBe(ids.length)
  })
})

describe('Suche im Befehlsmenü (V169)', () => {
  const list = commandList({ kind: 'item', item: task }, context(), t)
  const found = (query: string) => matchingCommands(list, query).map((command) => command.label)

  it('zeigt ohne Eingabe alles in fester Reihenfolge', () => {
    expect(matchingCommands(list, '  ')).toEqual(list)
  })

  it('achtet nicht auf Gross und Klein', () => {
    expect(found('VERSCHIEBEN: IN')).toEqual(['Verschieben: in 3 Tagen, 08:00'])
  })

  it('verlangt alle Wörter, in beliebiger Reihenfolge', () => {
    expect(found('woche versch')).toEqual(['Verschieben: nächste Woche, 08:00'])
    expect(found('gehe heute')).toEqual(['Gehe zu: Heute'])
    expect(found('gehe morgen')).toEqual([])
  })

  it('behält die Reihenfolge der Liste', () => {
    expect(found('neu')).toEqual(['Neuer Termin …', 'Neue Aufgabe …'])
  })
})

describe('Befehle der anderen Linus-Add-ins im Befehlsmenü (K12.14)', () => {
  const others = siblingCommandList([
    {
      addonId: 'search-addin@lod911',
      name: 'Linus-Suche',
      commands: [
        { id: 'search', title: 'Suche …', keywords: ['finden', 'Volltext'] },
        { id: 'settings', title: 'Einstellungen …' },
      ],
    },
  ])
  const labels = (list: ReturnType<typeof commandList>) => list.map((command) => command.label)

  it('stehen hinter den eigenen, im Kalender-Tab wie im Tab der Aufgaben', () => {
    const own = commandList(NONE, context(), t)

    expect(labels(commandList(NONE, context(), t, 'calendar', others))).toEqual([
      ...labels(own),
      'Suche …',
      'Einstellungen …',
    ])
    expect(labels(commandList(NONE, context(), t, 'tasks', others)).slice(-2)).toEqual([
      'Suche …',
      'Einstellungen …',
    ])
  })

  it('behalten alle eine eigene Kennung, auch bei gleichem Titel', () => {
    const ids = commandList(NONE, context(), t, 'calendar', others).map((command) => command.id)

    expect(new Set(ids).size).toBe(ids.length)
  })

  it('finden sich über Titel, Suchwörter und den Namen ihres Add-ins', () => {
    const list = commandList(NONE, context(), t, 'calendar', others)
    const found = (query: string) =>
      matchingCommands(list, query).map(({ label, hint }) => [label, hint])

    expect(found('volltext')).toEqual([['Suche …', 'Linus-Suche']])
    expect(found('linus-suche')).toEqual([
      ['Suche …', 'Linus-Suche'],
      ['Einstellungen …', 'Linus-Suche'],
    ])
    expect(found('einstellungen')).toEqual([
      ['Einstellungen …', ''],
      ['Einstellungen …', 'Linus-Suche'],
    ])
  })
})

describe('commandGroups: das Befehlsmenü ohne Suchwort', () => {
  const others = siblingCommandList([
    {
      addonId: 'search-addin@lod911',
      name: 'Linus-Suche',
      commands: [
        { id: 'search', title: 'Suche …' },
        { id: 'settings', title: 'Einstellungen …' },
      ],
    },
    {
      addonId: 'mail-addin@lod911',
      name: 'Linus-Editor',
      commands: [{ id: 'new-mail', title: 'Neue Mail' }],
    },
  ])
  const task = item({ id: 'a', type: 'task', title: 'Offerte', startMs: at(7, 9) })
  const shown = (target: CommandTarget, recent: string[] = [], place?: 'tasks') =>
    commandGroups(commandList(target, context(), t, place, others), recent, target, t).map(
      ({ title, commands }) => [title, commands.map((command) => command.label)],
    )
  const sorted = alphabetical<string>

  it('zeigt erst das eigene Add-in, dann die anderen nach ihrem Namen, je alphabetisch', () => {
    expect(shown(NONE)).toEqual([
      ['Linus-Kalender', sorted(GENERAL)],
      ['Linus-Editor', ['Neue Mail']],
      ['Linus-Suche', ['Einstellungen …', 'Suche …']],
    ])
  })

  it('stellt die Befehle zum gewählten Eintrag vor die des eigenen Add-ins', () => {
    const groups = shown({ kind: 'item', item: task })

    expect(groups.map(([title]) => title)).toEqual([
      'Zur Aufgabe',
      'Linus-Kalender',
      'Linus-Editor',
      'Linus-Suche',
    ])
    expect(groups[0]?.[1]).toContain('Erledigt')
    expect(groups[0]?.[1]).toEqual(sorted(groups[0]?.[1] as string[]))
    expect(groups[1]?.[1]).toEqual(sorted(GENERAL))
  })

  it('nennt die Gruppe nach dem, worauf sie wirkt', () => {
    const event = item({ id: 'b', title: 'Sitzung', startMs: at(7, 9), endMs: at(7, 10) })

    expect(shown({ kind: 'item', item: event })[0]?.[0]).toBe('Zum Termin')
    expect(shown({ kind: 'mail', subject: 'Offerte', recents: [] })[0]?.[0]).toBe('Zur Mail')
  })

  it('stellt die zuletzt verwendeten aller Add-ins zuoberst, den jüngsten zuerst', () => {
    const groups = shown({ kind: 'item', item: task }, [
      'sibling-search-search',
      'item-delete',
      'goto-today',
    ])

    expect(groups[0]).toEqual(['Zuletzt verwendet', ['Suche …', 'Löschen', 'Gehe zu: Heute']])
    expect(groups[1]?.[1]).not.toContain('Löschen')
    expect(groups[2]?.[1]).toEqual(sorted(GENERAL.filter((label) => label !== 'Gehe zu: Heute')))
    expect(groups.at(-1)).toEqual(['Linus-Suche', ['Einstellungen …']])
  })

  it('ordnet mit Suchwort gleich gute Treffer alphabetisch, ohne Gruppen', () => {
    const list = menuOrder(commandList(NONE, context(), t, 'calendar', others))

    expect(matchingCommands(list, 'neu').map(({ label }) => label)).toEqual([
      'Neue Aufgabe …',
      'Neue Mail',
      'Neuer Termin …',
    ])
  })

  it('zeigt zuletzt verwendete nur, wenn es sie hier gibt', () => {
    expect(shown(NONE, ['item-delete']).map(([title]) => title)).toEqual([
      'Linus-Kalender',
      'Linus-Editor',
      'Linus-Suche',
    ])
    expect(shown(NONE, ['table-refresh'], 'tasks')[0]).toEqual([
      'Zuletzt verwendet',
      ['Aktualisieren'],
    ])
  })

  it('merkt sich die Zeilen «zuletzt» der Schnellaktionen nicht: Ihr Inhalt wechselt', () => {
    const [first] = commandList(NONE, context(), t)
    const recents: RecentQuick[] = [
      { type: 'event', rule: 'days2', minute: 600, calendarId: 'home' },
    ]
    const mail = commandList({ kind: 'mail', subject: 'x', recents }, context(), t)

    expect(first && recentKey(first)).toBe('new-event')
    expect(mail.filter((command) => recentKey(command) === null).map(({ id }) => id)).toEqual([
      'recent-0',
    ])
  })
})
