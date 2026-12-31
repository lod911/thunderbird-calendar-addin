import { describe, expect, it, vi } from 'vitest'
import type { QuickActionChange, QuickActionFolder, QuickActionsState } from './quick-actions'
import {
  answerQuickActions,
  parseQuickActionChange,
  parseQuickActionsAnswer,
  parseQuickActionsState,
  quickActionsOver,
} from './quick-actions-conversation'

const ACTION = {
  id: 'a-1',
  name: 'Kündigungen',
  color: '#1f6feb',
  accountId: 'account1',
  folderPath: '/INBOX/K&APw-ndigungen',
}
const { id: _, ...DRAFT } = ACTION
const LISTED = { ...ACTION, folderName: 'Kündigungen' }
const STATE: QuickActionsState = {
  accounts: [
    {
      id: 'account1',
      name: 'Büro',
      address: 'anna@example.org',
      folders: [
        {
          path: '/INBOX',
          name: 'Posteingang',
          folders: [{ path: '/INBOX/K&APw-ndigungen', name: 'Kündigungen' }],
        },
      ],
    },
    { id: 'account2', name: 'Lokale Ordner', folders: [] },
  ],
  actions: [LISTED],
}

describe('Eine Änderung, wie Linus-Mail sie annimmt', () => {
  it.each<QuickActionChange>([
    { kind: 'add', draft: DRAFT },
    { kind: 'edit', id: 'a-1', changes: { name: 'Neu' } },
    {
      kind: 'edit',
      id: 'a-1',
      changes: { color: '#CF222E', target: { accountId: 'account2', folderPath: '/Neu' } },
    },
    { kind: 'remove', id: 'a-1' },
    { kind: 'restore', action: ACTION, at: 3 },
    // Den Grund «Name fehlt» nennt die Prüfung beim Speichern
    { kind: 'add', draft: { ...DRAFT, name: '' } },
  ])('geht unverändert durch: $kind', (change) => {
    expect(parseQuickActionChange(structuredClone(change))).toEqual(change)
  })

  it('nimmt nur mit, was sie kennt', () => {
    const change = { kind: 'add', draft: { ...DRAFT, id: 'eigene', script: 'x' }, force: true }
    expect(parseQuickActionChange(change)).toEqual({ kind: 'add', draft: DRAFT })
  })

  it.each([
    ['gar nichts', null],
    ['eine Liste', []],
    ['eine unbekannte Art', { kind: 'clear' }],
    ['Anlegen ohne Angaben', { kind: 'add' }],
    ['eine Farbe mit Namen', { kind: 'add', draft: { ...DRAFT, color: 'red' } }],
    ['eine Farbe mit Zusatz', { kind: 'add', draft: { ...DRAFT, color: '#1f6feb;x' } }],
    ['einen Namen ohne Ende', { kind: 'add', draft: { ...DRAFT, name: 'x'.repeat(1001) } }],
    ['einen Namen als Zahl', { kind: 'add', draft: { ...DRAFT, name: 7 } }],
    ['einen Pfad ohne «/»', { kind: 'add', draft: { ...DRAFT, folderPath: 'INBOX' } }],
    [
      'einen Pfad ohne Ende',
      { kind: 'add', draft: { ...DRAFT, folderPath: `/${'x'.repeat(8000)}` } },
    ],
    ['ein Konto ohne Kennung', { kind: 'add', draft: { ...DRAFT, accountId: '' } }],
    ['Bearbeiten ohne Kennung', { kind: 'edit', changes: { name: 'Neu' } }],
    ['Bearbeiten ohne Änderungen', { kind: 'edit', id: 'a-1' }],
    [
      'eine falsche neben einer richtigen',
      { kind: 'edit', id: 'a', changes: { name: 'N', color: '' } },
    ],
    ['ein halbes Ziel', { kind: 'edit', id: 'a', changes: { target: { accountId: 'b' } } }],
    ['ein leeres Ziel', { kind: 'edit', id: 'a', changes: { target: null } }],
    ['eine Kennung mit Leerschlag', { kind: 'remove', id: 'a 1' }],
    ['eine Kennung mit Anführungszeichen', { kind: 'remove', id: 'a"]' }],
    ['eine Kennung ohne Ende', { kind: 'remove', id: 'a'.repeat(101) }],
    ['Zurückholen ohne Kennung', { kind: 'restore', action: DRAFT, at: 0 }],
    ['einen Platz vor dem Anfang', { kind: 'restore', action: ACTION, at: -1 }],
    ['einen halben Platz', { kind: 'restore', action: ACTION, at: 0.5 }],
    ['einen Platz als Text', { kind: 'restore', action: ACTION, at: '0' }],
  ])('lehnt %s ab', (_what, change) => {
    expect(parseQuickActionChange(change)).toBeNull()
  })
})

describe('Der Stand, wie die anderen Add-ins ihn annehmen', () => {
  it('geht unverändert durch', () => {
    expect(parseQuickActionsState(structuredClone(STATE))).toEqual(STATE)
  })

  it('ohne Konten oder Quick Actions ist er keiner', () => {
    for (const value of [null, 'ja', [], {}, { accounts: [] }, { actions: [] }]) {
      expect(parseQuickActionsState(value)).toBeNull()
    }
  })

  it('lässt Unstimmiges einzeln weg', () => {
    const state = {
      accounts: [
        { id: 'account1', name: 'Büro', address: 7, folders: 'viele', secret: 'x' },
        { id: 'account1', name: 'Doppelt', folders: [] },
        { id: 'account2', folders: [] },
        {
          id: 'account3',
          name: 'Verein',
          folders: [
            { path: 'ohne', name: 'Ohne' },
            { path: '/Gut', name: 'Gut', folders: [7] },
          ],
        },
      ],
      actions: [LISTED, LISTED, { ...LISTED, id: 'b', color: 'rot' }, { ...ACTION, id: 'c' }],
    }
    expect(parseQuickActionsState(state)).toEqual({
      accounts: [
        { id: 'account1', name: 'Büro', folders: [] },
        { id: 'account3', name: 'Verein', folders: [{ path: '/Gut', name: 'Gut' }] },
      ],
      actions: [LISTED],
    })
  })

  it('kommt mit sehr vielen und mit endlos geschachtelten Ordnern zurecht', () => {
    const many = Array.from({ length: 20_000 }, (_each, index) => ({
      path: `/Kunde ${index}`,
      name: `Kunde ${index}`,
    }))
    const deep: QuickActionFolder = { path: '/Tief', name: 'Tief' }
    let last = deep
    for (let level = 0; level < 5000; level += 1) {
      const next: QuickActionFolder = { path: '/Tief', name: 'Tief' }
      last.folders = [next]
      last = next
    }
    const accounts = [{ id: 'account1', name: 'Büro', folders: [...many, deep] }]
    expect(parseQuickActionsState({ accounts, actions: [] })?.accounts[0]?.folders).toHaveLength(
      20_001,
    )
  })
})

describe('Die Antwort auf eine Änderung', () => {
  it('nennt den Stand danach, mit Kennung oder Grund', () => {
    expect(parseQuickActionsAnswer({ state: STATE, id: 'a-1' })).toEqual({
      state: STATE,
      id: 'a-1',
    })
    expect(parseQuickActionsAnswer({ state: STATE, problem: 'gone' })).toEqual({
      state: STATE,
      problem: 'gone',
    })
  })

  it('gilt nicht als gelungen, wenn sie einen unbekannten Grund nennt', () => {
    expect(parseQuickActionsAnswer({ state: STATE, problem: 'quotaExceeded' })).toBeNull()
    expect(parseQuickActionsAnswer({ state: STATE, problem: 'toString' })).toBeNull()
    expect(parseQuickActionsAnswer({ refused: true })).toBeNull()
  })
})

describe('Das Gespräch', () => {
  it('fragt Linus-Mail und liefert dessen Stand', async () => {
    const ask = vi.fn(async (request: { type: string }) =>
      request.type === 'quickActions' ? STATE : { state: STATE, id: 'a-1' },
    )
    const access = quickActionsOver(ask)
    expect(await access.load()).toEqual(STATE)
    const change: QuickActionChange = { kind: 'remove', id: 'a-1' }
    expect(await access.change(change)).toEqual({ state: STATE, id: 'a-1' })
    expect(ask.mock.calls).toEqual([
      [{ type: 'quickActions' }],
      [{ type: 'changeQuickActions', change }],
    ])
  })

  it('unterscheidet «antwortet nicht» von einer Antwort, die nicht zu brauchen ist', async () => {
    const silent = quickActionsOver(async () => undefined)
    expect(await silent.load()).toBeNull()
    expect(await silent.change({ kind: 'remove', id: 'a-1' })).toBeNull()

    const refusing = quickActionsOver(async () => ({ refused: true }))
    await expect(refusing.load()).rejects.toThrow('quickActions')
    await expect(refusing.change({ kind: 'remove', id: 'a-1' })).rejects.toThrow(
      'changeQuickActions',
    )
  })

  it('wartet 15 Sekunden auf eine Antwort, danach heisst es «antwortet nicht»', async () => {
    vi.useFakeTimers()
    try {
      const access = quickActionsOver(() => new Promise(() => {}))
      const answers = vi.fn()
      void access.load().then(answers)
      void access.change({ kind: 'remove', id: 'a-1' }).then(answers)
      await vi.advanceTimersByTimeAsync(14_999)
      expect(answers).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      expect(answers.mock.calls).toEqual([[null], [null]])

      // Nach einer Antwort läuft nichts weiter
      await quickActionsOver(async () => STATE).load()
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('beantwortet nur die beiden Fragen und reicht nur Geprüftes weiter', async () => {
    const access = {
      load: vi.fn(async () => STATE),
      change: vi.fn(async (_change: QuickActionChange) => ({ state: STATE })),
    }
    const answer = (message: unknown) => answerQuickActions(access, message)

    expect(await answer({ type: 'quickActions' })).toEqual(STATE)
    const change = { kind: 'remove', id: 'a-1' }
    expect(await answer({ type: 'changeQuickActions', change: { ...change, all: true } })).toEqual({
      state: STATE,
    })
    expect(access.change.mock.calls).toEqual([[change]])

    expect(await answer({ type: 'changeQuickActions', change: { kind: 'clear' } })).toEqual({
      refused: true,
    })
    for (const message of [null, 'quickActions', { type: 'settings' }, {}]) {
      expect(answer(message)).toBeUndefined()
    }
    expect(access.change).toHaveBeenCalledTimes(1)
  })
})
