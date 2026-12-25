import { describe, expect, it } from 'vitest'
import { calendar } from '../../../tests/support/items'
import { t } from '../../../tests/support/texts'
import type { DraftContext } from '../panel/draft'
import { DEFAULT_SETTINGS } from '../settings/settings'
import { type QuickMenuInput, quickChoice, quickMenu, quickMenuTitle } from './menu'
import type { RecentQuick } from './quick'

const work = calendar({ id: 'work', name: 'Arbeit' })
const home = calendar({ id: 'home', name: 'Privat' })
const context = (calendars = [work, home]): DraftContext => ({
  settings: DEFAULT_SETTINGS,
  calendars,
  // Mittwoch, 6. Januar 2027
  nowMs: new Date(2027, 0, 6, 15).getTime(),
})
const recent: RecentQuick = { type: 'task', rule: 'days3', minute: 14 * 60, calendarId: 'home' }
const input = (fields: Partial<QuickMenuInput> = {}): QuickMenuInput => ({
  subject: 'Offerte Umbau',
  recents: [],
  context: context(),
  ...fields,
})
const shown = (entries: ReturnType<typeof quickMenu>) =>
  entries.filter((entry) => entry.visible).map((entry) => entry.title ?? '—')

describe('Titel des Menüs (V162)', () => {
  it('nennt den Betreff der Mail', () => {
    expect(quickMenuTitle('Offerte Umbau', t)).toBe('Schnellaktionen für «Offerte Umbau»')
  })

  it('kürzt einen langen Betreff nach 40 Zeichen', () => {
    const long = 'Einladung zur ausserordentlichen Generalversammlung im Frühling'

    expect(quickMenuTitle(long, t)).toBe(
      'Schnellaktionen für «Einladung zur ausserordentlichen General…»',
    )
  })

  it('verdoppelt das Und-Zeichen, damit Thunderbird kein Kürzel daraus macht', () => {
    expect(quickMenuTitle('Kauf & Verkauf', t)).toBe('Schnellaktionen für «Kauf && Verkauf»')
  })

  it('steht ohne Mail allgemein da und nennt einen fehlenden Betreff', () => {
    expect(quickMenuTitle(null, t)).toBe('Schnellaktionen')
    expect(quickMenuTitle('  ', t)).toBe('Schnellaktionen für «(ohne Betreff)»')
  })
})

describe('Zeilen des Menüs (V162)', () => {
  it('zeigt in der Nachrichtenliste drei Aufgaben, «Aufgabe …» und «Termin …»', () => {
    const entries = quickMenu('list', input(), t)

    expect(shown(entries)).toEqual([
      'Linus-Kalender',
      'Schnellaktionen für «Offerte Umbau»',
      'Aufgabe: nächster Tag, 08:00',
      'Aufgabe: Freitag, 08:00',
      'Aufgabe: nächste Woche, 08:00',
      '—',
      'Aufgabe …',
      'Termin …',
    ])
    expect(entries[0]).toMatchObject({ id: 'quick-list', contexts: ['message_list'] })
    // Das Menü heisst wie das Add-in; die erste Zeile nennt die Mail und lässt sich nicht wählen
    expect(entries[1]).toMatchObject({ id: 'quick-list-about', parentId: 'quick-list' })
    expect(entries[2]).toMatchObject({ id: 'quick-list-next', parentId: 'quick-list' })
    expect(
      entries.filter((entry) => entry.visible && !entry.enabled).map((entry) => entry.id),
    ).toEqual(['quick-list-about'])
  })

  it('hängt «Zuletzt verwendet» an, wenn es etwas gibt', () => {
    const entries = quickMenu('list', input({ recents: [recent] }), t)

    expect(shown(entries).slice(8)).toEqual([
      '—',
      'Zuletzt verwendet',
      'Aufgabe: in 3 Tagen, 14:00 · Privat',
    ])
    expect(entries.find((entry) => entry.id === 'quick-list-head')?.enabled).toBe(false)
    expect(entries.find((entry) => entry.id === 'quick-list-recent0')?.enabled).toBe(true)
  })

  it('führt immer dieselben Zeilen, damit das Gerüst nur einmal angelegt wird', () => {
    const ids = (entries: ReturnType<typeof quickMenu>) => entries.map((entry) => entry.id)

    expect(ids(quickMenu('list', input(), t))).toEqual(
      ids(quickMenu('list', input({ recents: [recent, recent] }), t)),
    )
    expect(ids(quickMenu('page', input(), t))[0]).toBe('quick-page')
    // Auf einem Link, einer Markierung oder einem Bild meldet Thunderbird nicht «page»
    expect(quickMenu('page', input(), t)[0]?.contexts).toEqual([
      'page',
      'link',
      'selection',
      'image',
    ])
  })

  it('ist ohne Mail in der gezeigten Mail unsichtbar, in der Liste allgemein', () => {
    expect(quickMenu('page', input({ subject: null }), t)[0]).toMatchObject({ visible: false })
    const list = quickMenu('list', input({ subject: null }), t)
    expect(list[0]).toMatchObject({ visible: true, title: 'Linus-Kalender' })
    expect(list[1]).toMatchObject({ title: 'Schnellaktionen', enabled: false })
  })

  it('blendet es aus, wenn nicht genau eine Mail gewählt ist', () => {
    expect(quickMenu('list', input({ subject: null, isHidden: true }), t)[0]).toMatchObject({
      visible: false,
    })
  })

  it('sperrt die Aufgaben, wenn kein Kalender Aufgaben fasst', () => {
    const eventsOnly = calendar({ id: 'events', supportsTasks: false })
    const entries = quickMenu('list', input({ context: context([eventsOnly]) }), t)
    const enabled = (id: string) => entries.find((entry) => entry.id === id)?.enabled

    expect(enabled('quick-list-next')).toBe(false)
    expect(enabled('quick-list-friday')).toBe(false)
    expect(enabled('quick-list-week')).toBe(false)
    expect(enabled('quick-list-task')).toBe(false)
    expect(enabled('quick-list-event')).toBe(true)
  })
})

describe('Gewählte Zeile (V162)', () => {
  it('führt von den festen Zeilen zur Aufgabe zur Standardzeit', () => {
    expect(quickChoice('quick-list-friday', input())).toEqual({
      kind: 'action',
      action: { type: 'task', rule: 'friday', minute: 8 * 60, calendarId: null },
    })
    expect(quickChoice('quick-page-next', input())).toMatchObject({
      kind: 'action',
      action: { rule: 'next' },
    })
  })

  it('öffnet für «Aufgabe …» und «Termin …» das Feld', () => {
    expect(quickChoice('quick-list-task', input())).toEqual({ kind: 'panel', type: 'task' })
    expect(quickChoice('quick-page-event', input())).toEqual({ kind: 'panel', type: 'event' })
  })

  it('führt von «Zuletzt verwendet» zur gemerkten Zeile', () => {
    expect(quickChoice('quick-list-recent0', input({ recents: [recent] }))).toEqual({
      kind: 'action',
      action: recent,
    })
    expect(quickChoice('quick-list-recent1', input({ recents: [recent] }))).toBeNull()
  })

  it('überhört fremde Zeilen', () => {
    expect(quickChoice('mail-task', input())).toBeNull()
    expect(quickChoice(7, input())).toBeNull()
    expect(quickChoice('quick-list', input())).toBeNull()
    expect(quickChoice('quick-list-head', input())).toBeNull()
  })
})
