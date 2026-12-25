import { describe, expect, it } from 'vitest'
import { calendar } from '../../tests/support/items'
import { t } from '../../tests/support/texts'
import type { RecentQuick } from '../core/quick/quick'
import { DEFAULT_SETTINGS } from '../core/settings/settings'
import {
  hideQuickMenu,
  installQuickMenu,
  type QuickMenuApi,
  quickRequest,
  showQuickMenu,
} from './quick-menu'

const recent: RecentQuick = { type: 'event', rule: 'days2', minute: 10 * 60, calendarId: 'work' }

function fakeApi({ displayed = null as { id: number; subject: string } | null } = {}) {
  const created: Record<string, unknown>[] = []
  const updates = new Map<string, Record<string, unknown>>()
  const log: string[] = []
  const api: QuickMenuApi = {
    menus: {
      create: (properties) => void created.push(properties),
      update: async (id, properties) => {
        updates.set(id, properties)
      },
      refresh: async () => void log.push('refresh'),
    },
    loadSettings: async () => DEFAULT_SETTINGS,
    listCalendars: async () => [calendar({ id: 'work', name: 'Arbeit' })],
    loadRecents: async () => [recent],
    displayedMessage: async (tabId) => {
      log.push(`displayed ${tabId}`)
      return displayed
    },
    // Mittwoch, 6. Januar 2027
    now: () => new Date(2027, 0, 6, 15).getTime(),
    t,
  }
  return { api, created, updates, log }
}

const picked = (...subjects: string[]) => ({
  messages: subjects.map((subject, index) => ({ id: 40 + index, subject })),
})

describe('Gerüst der Schnellaktionen (V162)', () => {
  it('legt beide Menüs an: sichtbar in der Liste, unsichtbar in der gezeigten Mail', async () => {
    const { api, created } = fakeApi()

    await installQuickMenu(api)

    const parents = created.filter((entry) => !entry.parentId)
    expect(parents).toEqual([
      {
        id: 'quick-list',
        contexts: ['message_list'],
        title: 'Linus-Kalender',
        enabled: true,
        visible: true,
      },
      {
        id: 'quick-page',
        contexts: ['page', 'link', 'selection', 'image'],
        title: 'Linus-Kalender',
        enabled: true,
        visible: false,
      },
    ])
    expect(created.filter((entry) => entry.parentId === 'quick-list')).toHaveLength(13)
    expect(created.find((entry) => entry.id === 'quick-list-about')).toEqual({
      id: 'quick-list-about',
      parentId: 'quick-list',
      title: 'Schnellaktionen',
      enabled: false,
      visible: true,
    })
    expect(created.find((entry) => entry.id === 'quick-list-sep1')).toEqual({
      id: 'quick-list-sep1',
      parentId: 'quick-list',
      type: 'separator',
      visible: true,
    })
    expect(created.find((entry) => entry.id === 'quick-list-friday')).toMatchObject({
      parentId: 'quick-list',
      title: 'Aufgabe: Freitag, 08:00',
    })
  })
})

describe('Schnellaktionen beim Aufklappen (V162)', () => {
  it('nennt in der Liste den Betreff der einen gewählten Mail', async () => {
    const { api, updates, log } = fakeApi()

    await showQuickMenu(api, {
      contexts: ['message_list', 'all'],
      selectedMessages: picked('Hallo'),
    })

    expect(updates.get('quick-list')).toEqual({
      title: 'Linus-Kalender',
      enabled: true,
      visible: true,
    })
    expect(updates.get('quick-list-about')).toEqual({
      title: 'Schnellaktionen für «Hallo»',
      enabled: false,
      visible: true,
    })
    expect(updates.get('quick-list-recent0')).toEqual({
      title: 'Termin: in 2 Tagen, 10:00',
      enabled: true,
      visible: true,
    })
    expect(updates.get('quick-list-recent1')).toMatchObject({ visible: false })
    expect(updates.get('quick-list-sep2')).toEqual({ visible: true })
    expect([...updates.keys()].some((id) => id.startsWith('quick-page'))).toBe(false)
    expect(log).toEqual(['refresh'])
  })

  it('blendet das Menü aus, wenn mehrere Mails gewählt sind', async () => {
    const { api, updates } = fakeApi()

    await showQuickMenu(api, { contexts: ['message_list'], selectedMessages: picked('A', 'B') })

    expect(updates.get('quick-list')).toMatchObject({ visible: false })
  })

  it('zeigt es in der gezeigten Mail, wenn der Tab genau eine Mail zeigt', async () => {
    const { api, updates, log } = fakeApi({ displayed: { id: 7, subject: 'Offerte' } })

    await showQuickMenu(api, { contexts: ['page', 'all'] }, { id: 3 })

    expect(log).toEqual(['displayed 3', 'refresh'])
    expect(updates.get('quick-page')).toEqual({
      title: 'Linus-Kalender',
      enabled: true,
      visible: true,
    })
    expect(updates.get('quick-page-about')).toMatchObject({
      title: 'Schnellaktionen für «Offerte»',
    })
  })

  it('lässt es auf einer anderen Seite weg', async () => {
    const { api, updates } = fakeApi()

    await showQuickMenu(api, { contexts: ['link', 'all'] }, { id: 3 })

    expect(updates.get('quick-page')).toMatchObject({ visible: false })
  })

  it('überhört Menüs an anderer Stelle', async () => {
    const { api, updates, log } = fakeApi()

    await showQuickMenu(api, { contexts: ['message_display_action_menu'] }, { id: 3 })
    await showQuickMenu(api, { contexts: ['folder_pane'] }, { id: 3 })

    expect(updates.size).toBe(0)
    expect(log).toEqual([])
  })

  it('stellt nach dem Schliessen den neutralen Stand her', async () => {
    const { api, updates } = fakeApi()

    await hideQuickMenu(api)

    expect(Object.fromEntries(updates)).toEqual({
      'quick-list': { visible: true },
      'quick-list-about': { title: 'Schnellaktionen' },
      'quick-page': { visible: false },
    })
  })
})

describe('Gewählte Schnellaktion (V162)', () => {
  it('führt aus der Liste zur Aufgabe für die gewählte Mail', async () => {
    const { api } = fakeApi()

    const request = await quickRequest(api, {
      menuItemId: 'quick-list-friday',
      selectedMessages: picked('Hallo'),
    })

    expect(request).toEqual({
      messageId: 40,
      type: 'task',
      quick: { type: 'task', rule: 'friday', minute: 8 * 60, calendarId: null },
    })
  })

  it('führt aus der gezeigten Mail zur Mail des Tabs', async () => {
    const { api } = fakeApi({ displayed: { id: 7, subject: 'Offerte' } })

    expect(await quickRequest(api, { menuItemId: 'quick-page-event' }, { id: 3 })).toEqual({
      messageId: 7,
      type: 'event',
    })
  })

  it('führt von «Zuletzt verwendet» zum gemerkten Termin', async () => {
    const { api } = fakeApi()

    const request = await quickRequest(api, {
      menuItemId: 'quick-list-recent0',
      selectedMessages: picked('Hallo'),
    })

    expect(request).toEqual({
      messageId: 40,
      type: 'event',
      quick: { type: 'event', rule: 'days2', minute: 10 * 60, calendarId: null },
    })
  })

  it('tut nichts ohne genau eine Mail und bei fremden Zeilen', async () => {
    const { api } = fakeApi()

    expect(
      await quickRequest(api, {
        menuItemId: 'quick-list-next',
        selectedMessages: picked('A', 'B'),
      }),
    ).toBeNull()
    expect(await quickRequest(api, { menuItemId: 'quick-page-next' }, { id: 3 })).toBeNull()
    expect(
      await quickRequest(api, { menuItemId: 'mail-task', selectedMessages: picked('A') }),
    ).toBeNull()
  })
})
