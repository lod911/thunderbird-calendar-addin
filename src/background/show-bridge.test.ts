// K12.15: «Eintrag zeigen» von aussen, Seite Linus-Kalender: Ein anderes Linus-Add-in nennt einen
// Eintrag; Linus-Kalender sucht ihn und zeigt ihn in seinem Tab.
import { describe, expect, it } from 'vitest'
import { item } from '../../tests/support/items'
import type { Item, ItemRef } from '../core/calendar/types'
import { answerShowItem, type ShowBridgeApi } from './show-bridge'

const SEARCH = 'search-addin@lod911'
const EVENT = item({ id: 'sitzung', calendarId: 'work', type: 'event', startMs: 5_000 })
const TASK = item({ id: 'offerte', calendarId: 'work', type: 'task', startMs: 7_000, endMs: 7_000 })

function fakeApi({ items = [EVENT, TASK], error = null as string | null } = {}) {
  const log: unknown[][] = []
  const api: ShowBridgeApi = {
    lookUp: async (ref: ItemRef) => {
      log.push(['lookUp', ref])
      return (
        items.find((entry: Item) => entry.calendarId === ref.calendarId && entry.id === ref.id) ??
        null
      )
    },
    showInCalendar: async (found) => {
      log.push(['showInCalendar', found.id])
      if (error) throw new Error(error)
    },
    showInTasks: async (found) => {
      log.push(['showInTasks', found.id])
      if (error) throw new Error(error)
    },
  }
  return { api, log }
}
const ask = (fields: object = {}) => ({ type: 'showItem', calendarId: 'work', ...fields })

describe('«Eintrag zeigen» von aussen: Linus-Kalender antwortet (K12.15)', () => {
  it('zeigt einen Termin im Kalender-Tab', async () => {
    const { api, log } = fakeApi()

    expect(await answerShowItem(api, ask({ id: 'sitzung' }), SEARCH)).toEqual({ handled: true })

    expect(log).toEqual([
      ['lookUp', { calendarId: 'work', id: 'sitzung', recurrenceId: null }],
      ['showInCalendar', 'sitzung'],
    ])
  })

  it('zeigt eine Aufgabe im Tab «Linus-Aufgaben»', async () => {
    const { api, log } = fakeApi()

    expect(await answerShowItem(api, ask({ id: 'offerte' }), SEARCH)).toEqual({ handled: true })

    expect(log.at(-1)).toEqual(['showInTasks', 'offerte'])
  })

  it('zeigt eine Aufgabe auf Wunsch im Kalender-Tab und reicht das Vorkommen weiter', async () => {
    const { api, log } = fakeApi()

    const answer = await answerShowItem(
      api,
      ask({ id: 'offerte', recurrenceId: '20270113', target: 'calendar' }),
      SEARCH,
    )

    expect(answer).toEqual({ handled: true })
    expect(log).toEqual([
      ['lookUp', { calendarId: 'work', id: 'offerte', recurrenceId: '20270113' }],
      ['showInCalendar', 'offerte'],
    ])
  })

  it('öffnet nichts, wenn es den Eintrag nicht gibt', async () => {
    const { api, log } = fakeApi()

    expect(await answerShowItem(api, ask({ id: 'fehlt' }), SEARCH)).toEqual({ handled: false })

    expect(log).toEqual([['lookUp', { calendarId: 'work', id: 'fehlt', recurrenceId: null }]])
  })

  it('sucht gar nicht erst, wenn die Frage nicht zum Vertrag passt', async () => {
    const { api, log } = fakeApi()

    expect(await answerShowItem(api, ask({ id: '' }), SEARCH)).toEqual({ handled: false })
    expect(await answerShowItem(api, ask({ id: 'sitzung', target: 'mail' }), SEARCH)).toEqual({
      handled: false,
    })

    expect(log).toEqual([])
  })

  it('antwortet «nicht gezeigt», wenn das Suchen oder das Öffnen scheitert', async () => {
    const failing = fakeApi({ error: 'Kein Hauptfenster' })
    expect(await answerShowItem(failing.api, ask({ id: 'sitzung' }), SEARCH)).toEqual({
      handled: false,
    })

    const { api } = fakeApi()
    api.lookUp = async () => {
      throw new Error('Kalender nicht lesbar')
    }
    expect(await answerShowItem(api, ask({ id: 'sitzung' }), SEARCH)).toEqual({ handled: false })
  })

  it('antwortet nur den Linus-Add-ins, und nur auf diese Frage', () => {
    const { api, log } = fakeApi()

    expect(answerShowItem(api, ask({ id: 'sitzung' }), 'fremd@example.com')).toBeUndefined()
    expect(answerShowItem(api, ask({ id: 'sitzung' }), undefined)).toBeUndefined()
    expect(answerShowItem(api, { type: 'commands' }, SEARCH)).toBeUndefined()
    expect(answerShowItem(api, null, SEARCH)).toBeUndefined()

    expect(log).toEqual([])
  })
})
