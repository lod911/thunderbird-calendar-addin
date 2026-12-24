import { render } from 'preact'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { installFakeMessenger } from '../../tests/support/fake-messenger'
import type { Calendar, Item } from '../core/calendar/types'
import type { MeasurementSource } from '../core/measurement/measurement'
import { Measurement } from './Measurement'

let root: HTMLElement

beforeEach(() => {
  installFakeMessenger()
  root = document.createElement('div')
  document.body.append(root)
})
afterEach(() => {
  render(null, root)
  root.remove()
})

const calendar = { id: 'a', name: 'Büro', type: 'caldav', isDisabled: false } as Calendar
const source: MeasurementSource = {
  listCalendars: async () => [calendar],
  getItems: async () => [
    {
      calendarId: 'a',
      items: [{ recurrenceId: null }, { recurrenceId: 'r1' }] as Item[],
      durationMs: 17,
      error: null,
    },
  ],
  getTasks: async () => [],
}

const button = () => root.querySelector<HTMLButtonElement>('.measurement button')
const cells = () =>
  [...root.querySelectorAll('.measurement tbody tr > *')].map((c) => c.textContent)
const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 20))

describe('Messung im Kalender-Tab', () => {
  it('zeigt vor dem ersten Lauf nur den Knopf', () => {
    render(<Measurement source={source} />, root)

    expect(button()?.textContent).toBe('Messen')
    expect(root.querySelector('table')).toBeNull()
  })

  it('zeigt nach dem Lauf je Kalender Art, Zahlen und Lesezeit', async () => {
    render(<Measurement source={source} />, root)

    button()?.click()
    await settled()

    expect(cells()).toEqual(['Büro', 'caldav', '2', '1', '0', '17 ms'])
    expect(button()?.disabled).toBe(false)
  })

  it('sagt, wenn die Messung fehlschlägt', async () => {
    const broken = {
      ...source,
      listCalendars: () => Promise.reject(new Error('Experiment fehlt')),
    }
    render(<Measurement source={broken} />, root)

    button()?.click()
    await settled()

    expect(root.querySelector('[role=alert]')?.textContent).toContain(
      'Die Messung ist fehlgeschlagen: Experiment fehlt',
    )
  })
})
