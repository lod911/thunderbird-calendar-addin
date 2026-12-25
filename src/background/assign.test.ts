import { describe, expect, it } from 'vitest'
import type { Waiting } from '../core/calendar/types'
import { type AssignApi, afterSend } from './assign'

const NOW = new Date(2027, 0, 12, 9, 40).getTime()
const PENDING = {
  calendarId: 'work',
  id: 'belege',
  to: ['Erika Muster <erika@example.org>'],
  form: 'ics',
}

function fakeApi(stored: Record<number, unknown> = { 7: PENDING }) {
  const waiting: { calendarId: string; id: string; waiting: Waiting }[] = []
  const forgotten: number[] = []
  const api: AssignApi = {
    pending: async (tabId) => stored[tabId],
    forget: async (tabId) => {
      forgotten.push(tabId)
    },
    setWaiting: async (ref, value) => {
      waiting.push({ ...ref, waiting: value })
    },
    now: () => NOW,
  }
  return { api, waiting, forgotten }
}

describe('Nach dem Absenden der Mail zum Zuweisen (V172)', () => {
  it.each(['sendNow', 'sendLater'])('setzt «wartet auf …» nach «%s»', async (mode) => {
    const { api, waiting, forgotten } = fakeApi()

    expect(await afterSend(api, 7, { mode })).toBe(true)

    expect(waiting).toEqual([
      {
        calendarId: 'work',
        id: 'belege',
        waiting: { to: ['Erika Muster <erika@example.org>'], sinceMs: NOW, form: 'ics' },
      },
    ])
    expect(forgotten).toEqual([7])
  })

  it('nimmt die Empfänger der gesendeten Mail, wenn Thunderbird sie nennt', async () => {
    const { api, waiting } = fakeApi()

    await afterSend(api, 7, {
      mode: 'sendNow',
      details: { to: ['Max Beispiel <max@example.org>', 'rita@example.org'] },
    })

    expect(waiting[0]?.waiting.to).toEqual(['Max Beispiel <max@example.org>', 'rita@example.org'])
  })

  it.each([[undefined], [{}], [{ to: [] }], [{ to: 'erika@example.org' }], [{ to: [7] }]])(
    'bleibt bei den Empfängern aus dem Dialog, wenn Thunderbird nichts Brauchbares nennt (%j)',
    async (details) => {
      const { api, waiting } = fakeApi()

      await afterSend(api, 7, { mode: 'sendNow', ...(details && { details }) })

      expect(waiting[0]?.waiting.to).toEqual(PENDING.to)
    },
  )

  it('ändert nichts, wenn das Senden scheiterte; ein zweiter Versuch zählt', async () => {
    const { api, waiting, forgotten } = fakeApi()

    expect(await afterSend(api, 7, { mode: 'sendNow', error: 'Server nicht erreichbar' })).toBe(
      false,
    )
    expect(waiting).toEqual([])
    expect(forgotten).toEqual([])

    expect(await afterSend(api, 7, { mode: 'sendNow' })).toBe(true)
    expect(waiting).toHaveLength(1)
  })

  it('ändert nichts bei einer Mail, die nichts zuweist', async () => {
    const { api, waiting, forgotten } = fakeApi()

    expect(await afterSend(api, 8, { mode: 'sendNow' })).toBe(false)
    expect(waiting).toEqual([])
    expect(forgotten).toEqual([])
  })

  it.each([
    ['kein Objekt'],
    [{ ...PENDING, to: [] }],
    [{ ...PENDING, form: 'fax' }],
    [{ ...PENDING, id: '' }],
    [{ ...PENDING, calendarId: 7 }],
  ])('vergisst, was sich nicht lesen lässt (%j)', async (stored) => {
    const { api, waiting, forgotten } = fakeApi({ 7: stored })

    expect(await afterSend(api, 7, { mode: 'sendNow' })).toBe(false)
    expect(waiting).toEqual([])
    expect(forgotten).toEqual([7])
  })

  it('scheitert still, wenn es die Aufgabe nicht mehr gibt', async () => {
    const { api, forgotten } = fakeApi()
    api.setWaiting = async () => {
      throw new Error('notFound')
    }

    expect(await afterSend(api, 7, { mode: 'sendNow' })).toBe(false)
    expect(forgotten).toEqual([7])
  })
})
