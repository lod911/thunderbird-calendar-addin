// K12.14: das Befehls-Gespräch zwischen den Linus-Add-ins.
import { describe, expect, it } from 'vitest'
import { t } from '../../../tests/support/texts'
import {
  parseRunAnswer,
  parseSiblingCommands,
  quickActionCommandList,
  sharedCommands,
  sharedRun,
  siblingCommandList,
} from './conversation'

const SEARCH = 'search-addin@lod911'
const MAIL = 'mail-addin@lod911'

describe('Befehle, die Linus-Kalender den anderen Linus-Add-ins anbietet', () => {
  it('nennt, was ohne das fragende Fenster geht: Tabs öffnen, Neues anlegen, Bereiche, Abgleich, Einstellungen', () => {
    expect(sharedCommands(t).map(({ id, title }) => [id, title])).toEqual([
      ['open-calendar', 'Linus-Kalender öffnen'],
      ['open-tasks', 'Linus-Aufgaben öffnen'],
      ['new-event', 'Neuer Termin …'],
      ['new-task', 'Neue Aufgabe …'],
      ['goto-plan', 'Gehe zu: Planen'],
      ['goto-find', 'Gehe zu: Zeit finden'],
      ['goto-today', 'Gehe zu: Heute'],
      ['sync', 'Mit Server synchronisieren'],
      ['settings', 'Einstellungen von Linus-Kalender …'],
    ])
  })

  it('gibt jedem Befehl Suchwörter mit, aber nichts, was der Vertrag nicht kennt', () => {
    for (const command of sharedCommands(t)) {
      expect(Object.keys(command).sort()).toEqual(['id', 'keywords', 'title'])
      expect(command.keywords?.length).toBeGreaterThan(0)
    }
    expect(sharedCommands(t).find(({ id }) => id === 'new-event')?.keywords).toContain('Kalender')
  })

  it('weiss zu jeder Kennung, was auszuführen ist', () => {
    expect(sharedRun('open-tasks')).toEqual({ kind: 'openTab', tab: 'tasks' })
    expect(sharedRun('open-calendar')).toEqual({ kind: 'openTab', tab: 'calendar' })
    expect(sharedRun('new-task')).toEqual({ kind: 'new', type: 'task' })
    expect(sharedRun('goto-find')).toEqual({ kind: 'area', area: 'findTime' })
    expect(sharedRun('settings')).toEqual({ kind: 'settings' })
    expect(sharedRun('sync')).toEqual({ kind: 'sync' })
    for (const { id } of sharedCommands(t)) expect(sharedRun(id)).not.toBeNull()
  })

  it('kennt nichts anderes', () => {
    expect(sharedRun('item-delete')).toBeNull()
    expect(sharedRun(7)).toBeNull()
    expect(sharedRun(undefined)).toBeNull()
  })
})

describe('Befehle eines Geschwister-Add-ins, geprüft', () => {
  const answer = {
    name: 'Linus-Suche',
    commands: [
      { id: 'search', title: 'Suche …', hint: 'Im Such-Tab', keys: 'Ctrl+K', keywords: ['finden'] },
      { id: 'new-tab', title: 'Neuer Such-Tab' },
    ],
  }

  it('übernimmt Kennung, Titel und was der Vertrag sonst erlaubt', () => {
    expect(parseSiblingCommands(SEARCH, answer)).toEqual({
      addonId: SEARCH,
      name: 'Linus-Suche',
      commands: [
        {
          id: 'search',
          title: 'Suche …',
          hint: 'Im Such-Tab',
          keys: 'Ctrl+K',
          keywords: ['finden'],
        },
        { id: 'new-tab', title: 'Neuer Such-Tab' },
      ],
    })
  })

  it('lässt einen Befehl einzeln weg, der nicht passt; die anderen bleiben', () => {
    const commands = [
      { id: '', title: 'Ohne Kennung' },
      { id: 'no-title' },
      { id: 'bad-hint', title: 'Hinweis ist kein Text', hint: 7 },
      { id: 'bad-keys', title: 'Tasten sind kein Text', keys: ['Ctrl'] },
      { id: 'bad-words', title: 'Suchwörter sind keine Liste von Texten', keywords: ['a', 3] },
      'search',
      null,
      { id: 'search', title: 'Suche …', fremd: 'fällt weg' },
      { id: 'search', title: 'Doppelte Kennung' },
    ]

    expect(parseSiblingCommands(SEARCH, { name: 'Linus-Suche', commands })?.commands).toEqual([
      { id: 'search', title: 'Suche …' },
    ])
  })

  it('nimmt den bekannten Namen, wenn das Add-in sich nicht nennt', () => {
    const { commands } = answer

    expect(parseSiblingCommands(SEARCH, { commands })?.name).toBe('Linus-Suche')
    expect(parseSiblingCommands(MAIL, { name: '  ', commands })?.name).toBe('Linus-Editor')
  })

  it('kennt nur die Linus-Add-ins, und nur Antworten mit mindestens einem Befehl', () => {
    expect(parseSiblingCommands('fremd@example.com', answer)).toBeNull()
    expect(parseSiblingCommands('calendar-addin@lod911', answer)).toBeNull()
    expect(parseSiblingCommands(SEARCH, null)).toBeNull()
    expect(parseSiblingCommands(SEARCH, { name: 'Linus-Suche' })).toBeNull()
    expect(
      parseSiblingCommands(SEARCH, { name: 'Linus-Suche', commands: [{ id: 'x' }] }),
    ).toBeNull()
  })

  it('liest die Antwort auf «runCommand» streng', () => {
    expect(parseRunAnswer({ ok: true })).toBe(true)
    expect(parseRunAnswer({ ok: false })).toBe(false)
    expect(parseRunAnswer({ ok: 'true' })).toBe(false)
    expect(parseRunAnswer(null)).toBe(false)
  })
})

describe('Quick Actions von Linus-Mail im Befehlsmenü', () => {
  const [free, blocked] = quickActionCommandList({
    windowId: 3,
    selection: 'abc',
    actions: [
      { id: 'a-1', name: 'Offerten', color: '#6f42c1', detail: 'Büro', keywords: ['verschieben'] },
      {
        id: 'a-2',
        name: 'Belege',
        color: '#cf222e',
        detail: 'Zielordner fehlt',
        hint: '«Belege» geht nicht: Den Zielordner gibt es nicht mehr.',
        blocked: true,
      },
    ],
  })

  it('stehen beim Linus-Editor, rechts das Konto', () => {
    expect(free).toEqual({
      id: 'sibling-editor-quick-action-a-1',
      label: 'Quick Action: Offerten',
      hint: 'Büro',
      run: { kind: 'quickAction', run: { id: 'a-1', windowId: 3, selection: 'abc' } },
      keywords: ['Linus-Editor', 'verschieben'],
      addon: 'Linus-Editor',
      color: '#6f42c1',
    })
  })

  it('gesperrte nennen kurz den Grund, der ganze erklärt', () => {
    expect(blocked).toMatchObject({
      hint: 'Zielordner fehlt',
      title: '«Belege» geht nicht: Den Zielordner gibt es nicht mehr.',
      isBlocked: true,
    })
  })

  it('sind ohne eindeutiges Hauptfenster alle gesperrt', () => {
    const [command] = quickActionCommandList({
      windowId: null,
      selection: '',
      actions: [{ id: 'a-1', name: 'Offerten', color: '#6f42c1', detail: 'Büro' }],
    })
    expect(command?.isBlocked).toBe(true)
  })

  it('fehlen, wenn Linus-Mail keine nennt', () => {
    expect(quickActionCommandList(null)).toEqual([])
  })
})

describe('Befehle der Geschwister im Befehlsmenü', () => {
  const siblings = [
    {
      addonId: SEARCH,
      name: 'Linus-Suche',
      commands: [
        {
          id: 'search',
          title: 'Suche …',
          hint: 'Im Such-Tab',
          keys: 'Ctrl+K',
          keywords: ['finden'],
        },
        { id: 'settings', title: 'Einstellungen …' },
      ],
    },
    { addonId: MAIL, name: 'Linus-Editor', commands: [{ id: 'new-mail', title: 'Neue Mail' }] },
  ]

  it('zeigt den Titel, rechts den Namen des Add-ins und die Tasten', () => {
    expect(siblingCommandList(siblings).map(({ label, hint }) => [label, hint])).toEqual([
      ['Suche …', 'Linus-Suche · Ctrl+K'],
      ['Einstellungen …', 'Linus-Suche'],
      ['Neue Mail', 'Linus-Editor'],
    ])
  })

  it('führt über das Add-in aus, dem der Befehl gehört', () => {
    const [search, , mail] = siblingCommandList(siblings)

    expect(search?.run).toEqual({ kind: 'sibling', addonId: SEARCH, id: 'search' })
    expect(mail?.run).toEqual({ kind: 'sibling', addonId: MAIL, id: 'new-mail' })
  })

  it('hält gleiche Kennungen verschiedener Add-ins auseinander', () => {
    const ids = siblingCommandList(siblings).map(({ id }) => id)

    expect(ids).toEqual([
      'sibling-search-search',
      'sibling-search-settings',
      'sibling-editor-new-mail',
    ])
  })

  it('gibt der Suche den Namen des Add-ins und die Suchwörter mit; der Hinweis erklärt', () => {
    const [search] = siblingCommandList(siblings)

    expect(search?.keywords).toEqual(['Linus-Suche', 'finden'])
    expect(search?.title).toBe('Im Such-Tab')
  })
})
