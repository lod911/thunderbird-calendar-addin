// K12.13: Das Hintergrundskript führt aus, was im Fenster der Erinnerungen geklickt wurde. So
// läuft die Arbeit weiter, wenn das Fenster schon zu ist.
import { describe, expect, it } from 'vitest'
import { item } from '../../tests/support/items'
import type { Item } from '../core/calendar/types'
import type { ReminderFailure, ReminderWork } from '../core/reminder/work'
import { itemKey } from '../core/view-cache/view-cache'
import {
  afterWindowClosed,
  answerReminderWindow,
  type ReminderWorkApi,
  settleReminder,
} from './reminder-work'

const chore = () => item({ id: 'belege', type: 'task', title: 'Belege einreichen' })
const done = (fields: Partial<ReminderWork> = {}): ReminderWork => ({
  item: chore(),
  changes: { isCompleted: true },
  options: {},
  ...fields,
})

function fakeApi({
  modifyError = null as string | null,
  dismissError = null as string | null,
  showError = null as string | null,
  failures = [] as ReminderFailure[],
} = {}) {
  const log: unknown[][] = []
  let stored = failures
  const api: ReminderWorkApi = {
    modify: async (entry, changes, options) => {
      log.push(['modify', entry.id, changes, options])
      if (modifyError) throw new Error(modifyError)
      return { ...entry, ...changes } as Item
    },
    dismiss: async (entry) => {
      log.push(['dismiss', entry.id])
      if (dismissError) throw new Error(dismissError)
    },
    failures: async () => stored,
    saveFailures: async (list) => {
      // Wie der Speicher: Zwischen Lesen und Schreiben vergeht Zeit
      await Promise.resolve()
      stored = list
    },
    showWindow: async () => {
      log.push(['showWindow'])
      if (showError) throw new Error(showError)
    },
  }
  return { api, log, failures: () => stored }
}
const failure = (error: string): ReminderFailure => ({
  key: itemKey(chore()),
  title: 'Belege einreichen',
  error,
})

describe('Arbeit aus dem Fenster der Erinnerungen (K12.13)', () => {
  it('ändert den Eintrag und verwirft danach seine Erinnerung', async () => {
    const { api, log } = fakeApi()

    const outcome = await settleReminder(api, done({ options: { scope: 'this' } }))

    expect(log).toEqual([
      ['modify', 'belege', { isCompleted: true }, { scope: 'this' }],
      ['dismiss', 'belege'],
    ])
    expect(outcome).toEqual({ ok: true, saved: { ...chore(), id: 'belege', isCompleted: true } })
  })

  it('verwirft nur, wenn nichts zu ändern ist', async () => {
    const { api, log } = fakeApi()

    const outcome = await settleReminder(api, done({ changes: null }))

    expect(log).toEqual([['dismiss', 'belege']])
    expect(outcome).toEqual({ ok: true, saved: null })
  })

  it('lässt die Erinnerung stehen, wenn das Ändern scheitert, merkt den Fehler und zeigt das Fenster', async () => {
    const { api, log, failures } = fakeApi({ modifyError: 'Server nicht erreichbar' })

    const outcome = await settleReminder(api, done())

    expect(log).toEqual([['modify', 'belege', { isCompleted: true }, {}], ['showWindow']])
    expect(failures()).toEqual([failure('Server nicht erreichbar')])
    expect(outcome).toEqual({ ok: false, error: 'Server nicht erreichbar' })
  })

  it('nimmt es hin, wenn nach der Änderung nur das Verwerfen scheitert: Thunderbird nimmt die Erinnerung selbst weg', async () => {
    const { api, log, failures } = fakeApi({ dismissError: 'unbekannt' })

    const outcome = await settleReminder(api, done())

    expect(outcome.ok).toBe(true)
    expect(failures()).toEqual([])
    expect(log).not.toContainEqual(['showWindow'])
  })

  it('meldet es, wenn das blosse Verwerfen scheitert', async () => {
    const { api, log, failures } = fakeApi({ dismissError: 'Kalender gesperrt' })

    const outcome = await settleReminder(api, done({ changes: null }))

    expect(outcome).toEqual({ ok: false, error: 'Kalender gesperrt' })
    expect(failures()).toEqual([failure('Kalender gesperrt')])
    expect(log).toContainEqual(['showWindow'])
  })

  it('verliert keinen von zwei Fehlern, die fast gleichzeitig kommen', async () => {
    const { api, failures } = fakeApi({ modifyError: 'Server nicht erreichbar' })
    const other = item({ id: 'sitzung', title: 'Sitzung' })

    await Promise.all([
      settleReminder(api, done()),
      settleReminder(api, done({ item: other, changes: { startMs: 5 } })),
    ])

    expect(failures().map((entry) => entry.title)).toEqual(['Belege einreichen', 'Sitzung'])
  })

  it('gibt den Ausgang auch zurück, wenn sich das Fenster nicht zeigen lässt', async () => {
    const { api, failures } = fakeApi({ modifyError: 'Server nicht erreichbar', showError: 'zu' })

    expect(await settleReminder(api, done())).toEqual({
      ok: false,
      error: 'Server nicht erreichbar',
    })
    expect(failures()).toHaveLength(1)
  })
})

describe('Fragen des Fensters der Erinnerungen', () => {
  it('führt übergebene Arbeit aus und antwortet mit dem Ausgang', async () => {
    const { api, log } = fakeApi()

    const answer = await answerReminderWindow(api, { type: 'reminderWork', work: done() })

    expect(log.map(([name]) => name)).toEqual(['modify', 'dismiss'])
    expect(answer).toMatchObject({ ok: true })
  })

  it('bestätigt, dass alles Übergebene angekommen ist', async () => {
    const { api, log } = fakeApi()

    expect(await answerReminderWindow(api, { type: 'reminderWorkSent' })).toBe(true)
    expect(log).toEqual([])
  })

  it('gibt die gemerkten Fehler genau einmal heraus', async () => {
    const { api, failures } = fakeApi({ failures: [failure('Server nicht erreichbar')] })

    expect(await answerReminderWindow(api, { type: 'reminderFailuresTaken' })).toEqual([
      failure('Server nicht erreichbar'),
    ])
    expect(failures()).toEqual([])
    expect(await answerReminderWindow(api, { type: 'reminderFailuresTaken' })).toEqual([])
  })

  it('überhört, was nicht vom Fenster der Erinnerungen kommt', () => {
    const { api } = fakeApi()

    expect(answerReminderWindow(api, { type: 'cardRequest' })).toBeUndefined()
    expect(answerReminderWindow(api, null)).toBeUndefined()
  })
})

describe('Das Fenster der Erinnerungen ist zu', () => {
  it('zeigt es wieder, solange ein Fehler noch nicht gemeldet ist', async () => {
    const { api, log } = fakeApi({ failures: [failure('Server nicht erreichbar')] })

    await afterWindowClosed(api)

    expect(log).toEqual([['showWindow']])
  })

  it('bleibt ohne Fehler still', async () => {
    const { api, log } = fakeApi()

    await afterWindowClosed(api)

    expect(log).toEqual([])
  })
})
