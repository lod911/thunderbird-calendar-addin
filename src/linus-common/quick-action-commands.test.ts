import { describe, expect, it, vi } from 'vitest'
import {
  answerQuickActionCommands,
  lockForOtherMails,
  parseQuickActionMenu,
  type QuickActionMenu,
  quickActionCommandsOver,
} from './quick-action-commands'

const MENU: QuickActionMenu = {
  windowId: 3,
  selection: 'abc123',
  actions: [
    {
      id: 'a-1',
      name: 'Offerten',
      color: '#6f42c1',
      detail: 'Büro',
      keywords: ['Büro', 'verschieben'],
    },
    {
      id: 'a-2',
      name: 'Belege',
      color: '#cf222e',
      detail: 'Zielordner fehlt',
      hint: '«Belege» geht nicht: Den Zielordner gibt es nicht mehr.',
      blocked: true,
    },
  ],
}
const RUN = { id: 'a-1', windowId: 3, selection: 'abc123' }

describe('Die Quick Actions fürs Befehlsmenü, wie die anderen Add-ins sie annehmen', () => {
  it('gehen unverändert durch', () => {
    expect(parseQuickActionMenu(structuredClone(MENU))).toEqual(MENU)
    expect(parseQuickActionMenu({ ...MENU, windowId: null })?.windowId).toBeNull()
  })

  it.each([
    ['gar nichts', null],
    ['eine Liste', []],
    ['keine Quick Actions', { windowId: 3, selection: 'a' }],
    ['kein Fenster', { ...MENU, windowId: '3' }],
    ['keine Markierung', { ...MENU, selection: 7 }],
    ['eine Markierung ohne Ende', { ...MENU, selection: 'x'.repeat(201) }],
  ])('ohne brauchbare Angaben fehlen sie: %s', (_what, value) => {
    expect(parseQuickActionMenu(value)).toBeNull()
  })

  it('lässt Unstimmiges einzeln weg, und jede Kennung gilt nur einmal', () => {
    const [good] = MENU.actions
    const actions = [
      { ...good, script: 'x' },
      { ...good, name: 'Doppelt' },
      { ...good, id: 'b', name: '' },
      { ...good, id: 'c d' },
      { ...good, id: 'e', color: 'red' },
      { ...good, id: 'f', detail: 7 },
      { ...good, id: 'g', hint: {} },
      { ...good, id: 'h', keywords: 'viele' },
      null,
    ]
    expect(parseQuickActionMenu({ ...MENU, actions })?.actions).toEqual([good])
  })

  it('gilt im Zweifel als gesperrt', () => {
    const actions = [{ ...MENU.actions[0], blocked: 'nein' }]
    expect(parseQuickActionMenu({ ...MENU, actions })?.actions[0]?.blocked).toBe(true)
  })
})

describe('Die fragende Seite', () => {
  it('fragt mit dem Fenster, aus dem das Menü geöffnet wurde', async () => {
    const ask = vi.fn(async () => MENU)
    expect(await quickActionCommandsOver(ask).load(3)).toEqual(MENU)
    expect(ask).toHaveBeenCalledWith({ type: 'quickActionCommands', windowId: 3 })
  })

  it.each([undefined, null, { refused: true }])(
    'ohne brauchbare Antwort fehlen sie: %j',
    async (said) => {
      expect(await quickActionCommandsOver(async () => said).load(null)).toBeNull()
    },
  )

  it('sie fehlen auch, wenn das Fragen scheitert', async () => {
    const access = quickActionCommandsOver(async () => Promise.reject(new Error('weg')))
    expect(await access.load(3)).toBeNull()
    expect((await access.run(RUN)).ok).toBe(false)
  })

  it('gibt beim Ausführen Fenster und Markierung mit und den Grund einer Ablehnung zurück', async () => {
    const ask = vi.fn(async (): Promise<unknown> => ({ ok: true }))
    const access = quickActionCommandsOver(ask)
    expect(await access.run(RUN)).toEqual({ ok: true })
    expect(ask).toHaveBeenCalledWith({ type: 'runQuickAction', ...RUN })

    ask.mockResolvedValue({ ok: false, message: 'Die Markierung hat sich geändert.' })
    expect(await access.run(RUN)).toEqual({
      ok: false,
      message: 'Die Markierung hat sich geändert.',
    })
  })

  it('sagt ohne Grund, dass nichts verschoben wurde, und ohne Antwort, dass es offen ist', async () => {
    const run = (said: unknown) => quickActionCommandsOver(async () => said).run(RUN)
    expect(await run({ ok: false })).toEqual({
      ok: false,
      message: 'Das hat nicht geklappt. Versuche es nochmals.',
    })
    for (const said of [undefined, 'ja', { ok: 1 }]) {
      expect(await run(said)).toEqual({
        ok: false,
        message: 'Linus-Mail antwortet nicht. Sieh nach, ob die Mails verschoben wurden.',
      })
    }
  })

  it('wartet nur kurz auf die Liste, aufs Ausführen länger als Linus-Mail selbst', async () => {
    vi.useFakeTimers()
    try {
      const access = quickActionCommandsOver(() => new Promise(() => {}))
      const loaded = vi.fn()
      const ran = vi.fn()
      void access.load(3).then(loaded)
      void access.run(RUN).then(ran)
      await vi.advanceTimersByTimeAsync(5000)
      expect(loaded).toHaveBeenCalledWith(null)
      await vi.advanceTimersByTimeAsync(14_000)
      expect(ran).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1000)
      expect(ran).toHaveBeenCalledTimes(1)
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('Ein Menü, das die markierten Mails schon beim Öffnen nennt', () => {
  it('lässt alles, wie es ist, solange dieselben markiert sind', () => {
    expect(lockForOtherMails(MENU, 'abc123')).toBe(MENU)
    expect(lockForOtherMails(null, 'abc123')).toBeNull()
  })

  it.each(['anderes', ''])('sperrt sonst jede und sagt warum: «%s»', (selection) => {
    const locked = lockForOtherMails(MENU, selection)
    expect(locked?.actions).toEqual(
      MENU.actions.map((action) => ({
        ...action,
        detail: 'Andere Mails markiert',
        hint: `«${action.name}» geht nicht: Inzwischen ist etwas anderes markiert.`,
        blocked: true,
      })),
    )
    // Der Fingerabdruck der anderen Mails geht nicht weiter
    expect(locked?.selection).toBe(selection)
  })
})

describe('Die antwortende Seite in Linus-Mail', () => {
  const host = () => ({
    load: vi.fn(async (_windowId: number | null) => MENU),
    run: vi.fn(async (_run: typeof RUN) => ({ ok: true as const })),
  })

  it('reicht nur Geprüftes weiter', async () => {
    const access = host()
    expect(
      await answerQuickActionCommands(access, { type: 'quickActionCommands', windowId: 3 }),
    ).toBe(MENU)
    await answerQuickActionCommands(access, { type: 'quickActionCommands', windowId: null })
    expect(access.load.mock.calls).toEqual([[3], [null]])

    const message = { type: 'runQuickAction', ...RUN, force: true }
    expect(await answerQuickActionCommands(access, message)).toEqual({ ok: true })
    expect(access.run.mock.calls).toEqual([[RUN]])
  })

  it('führt nichts aus, was nicht ganz stimmt', async () => {
    const access = host()
    for (const wrong of [
      { id: 'a 1' },
      { id: undefined },
      { windowId: null },
      { windowId: -1 },
      { windowId: 1.5 },
      { windowId: '3' },
      { selection: '' },
      { selection: undefined },
      { selection: 'x'.repeat(201) },
    ]) {
      const message = { type: 'runQuickAction', ...RUN, ...wrong }
      expect(await answerQuickActionCommands(access, message)).toEqual({ ok: false })
    }
    expect(access.run).not.toHaveBeenCalled()
  })

  it('nennt ohne brauchbares Fenster keine', async () => {
    const access = host()
    for (const windowId of [undefined, 'alle', -1]) {
      const message = { type: 'quickActionCommands', windowId }
      expect(await answerQuickActionCommands(access, message)).toBeNull()
    }
    expect(access.load).not.toHaveBeenCalled()
  })

  it('überhört jede andere Frage', () => {
    for (const message of [null, 'runQuickAction', {}, { type: 'commands' }]) {
      expect(answerQuickActionCommands(host(), message)).toBeUndefined()
    }
  })
})
