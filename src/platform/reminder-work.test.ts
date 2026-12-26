import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { item } from '../../tests/support/items'
import type { ReminderWork } from '../core/reminder/work'
import {
  onReminderFailures,
  reminderWorkSent,
  sendReminderWork,
  storedReminderFailures,
  storeReminderFailures,
  takeReminderFailures,
} from './reminder-work'

type Changed = (changes: Record<string, { newValue?: unknown }>, area: string) => void

const listeners = new Set<Changed>()
let session: Record<string, unknown> = {}
const api = {
  runtime: { sendMessage: vi.fn(async (_message: unknown): Promise<unknown> => undefined) },
  storage: {
    session: {
      get: vi.fn(async (key: string) => (key in session ? { [key]: session[key] } : {})),
      set: vi.fn(async (values: Record<string, unknown>) => {
        session = { ...session, ...values }
      }),
    },
    onChanged: {
      addListener: (listener: Changed) => void listeners.add(listener),
      removeListener: (listener: Changed) => void listeners.delete(listener),
    },
  },
}
const failure = { key: 'work\nbelege\n', title: 'Belege', error: 'Server nicht erreichbar' }
const work = (): ReminderWork => ({
  item: item({ id: 'belege', type: 'task' }),
  changes: { isCompleted: true },
  options: {},
})

beforeEach(() => {
  session = {}
  listeners.clear()
  vi.stubGlobal('messenger', api)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('Das Fenster der Erinnerungen übergibt seine Arbeit (K12.13)', () => {
  it('schickt die Arbeit dem Hintergrundskript und gibt dessen Ausgang zurück', async () => {
    const sent = work()
    api.runtime.sendMessage.mockResolvedValueOnce({ ok: true, saved: null })

    expect(await sendReminderWork(sent)).toEqual({ ok: true, saved: null })
    expect(api.runtime.sendMessage).toHaveBeenCalledExactlyOnceWith({
      type: 'reminderWork',
      work: sent,
    })
  })

  it('meldet als gescheitert, wenn das Hintergrundskript nicht oder nicht verständlich antwortet', async () => {
    expect(await sendReminderWork(work())).toMatchObject({ ok: false, isUnsent: true })

    api.runtime.sendMessage.mockRejectedValueOnce(new Error('Kein Empfänger'))

    expect(await sendReminderWork(work())).toEqual({
      ok: false,
      error: 'Kein Empfänger',
      isUnsent: true,
    })
  })

  it('bestätigt das Ankommen nur, wenn das Hintergrundskript es bestätigt', async () => {
    api.runtime.sendMessage.mockResolvedValueOnce(true)

    await expect(reminderWorkSent()).resolves.toBeUndefined()
    expect(api.runtime.sendMessage).toHaveBeenCalledExactlyOnceWith({ type: 'reminderWorkSent' })
    await expect(reminderWorkSent()).rejects.toThrow()
  })

  it('holt die gemerkten Fehler ab', async () => {
    api.runtime.sendMessage.mockResolvedValueOnce([failure, { key: 7 }])

    expect(await takeReminderFailures()).toEqual([failure])
    expect(api.runtime.sendMessage).toHaveBeenCalledExactlyOnceWith({
      type: 'reminderFailuresTaken',
    })
  })

  it('meldet neue Fehler, bis der Zuhörer sich abmeldet', () => {
    const heard = vi.fn()
    const stop = onReminderFailures(heard)
    const tell = (changes: Record<string, { newValue?: unknown }>, area: string) => {
      for (const listener of listeners) listener(changes, area)
    }

    tell({ reminderFailures: { newValue: [failure] } }, 'session')
    // Abgeholt (leer), ein anderer Schlüssel, ein anderer Speicher: nichts zu melden
    tell({ reminderFailures: { newValue: [] } }, 'session')
    tell({ takeoverState: { newValue: [failure] } }, 'session')
    tell({ reminderFailures: { newValue: [failure] } }, 'local')

    expect(heard).toHaveBeenCalledTimes(1)

    stop()
    tell({ reminderFailures: { newValue: [failure] } }, 'session')

    expect(heard).toHaveBeenCalledTimes(1)
  })
})

describe('Das Hintergrundskript merkt Fehler bis zum nächsten Fenster', () => {
  it('liest, was es geschrieben hat; ohne Eintrag ist die Liste leer', async () => {
    expect(await storedReminderFailures()).toEqual([])

    await storeReminderFailures([failure])

    expect(await storedReminderFailures()).toEqual([failure])
    expect(api.storage.session.set).toHaveBeenCalledExactlyOnceWith({ reminderFailures: [failure] })
  })
})
