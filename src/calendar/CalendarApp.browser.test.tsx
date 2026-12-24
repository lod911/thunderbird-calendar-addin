import { render } from 'preact'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { installFakeMessenger } from '../../tests/support/fake-messenger'
import type { Area } from '../core/settings/settings'
import { CalendarApp } from './CalendarApp'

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

const source = {
  listCalendars: async () => [],
  getItems: async () => [],
  getTasks: async () => [],
}
const show = (startArea: Area) =>
  render(<CalendarApp startArea={startArea} source={source} />, root)
const areaButtons = () => [
  ...root.querySelectorAll<HTMLButtonElement>('[role=group][aria-label="Bereich"] button'),
]
const pressed = () => areaButtons().find((button) => button.getAttribute('aria-pressed') === 'true')
const settled = () => new Promise<void>((resolve) => setTimeout(resolve))

describe('Gerüst des Kalender-Tabs', () => {
  it('zeigt die Bereiche in der Reihenfolge Planen, Zeit finden, Heute', () => {
    show('plan')

    expect(areaButtons().map((button) => button.textContent)).toEqual([
      'Planen',
      'Zeit finden',
      'Heute',
    ])
  })

  it('öffnet den eingestellten Startbereich', () => {
    show('today')

    expect(pressed()?.textContent).toBe('Heute')
    expect(root.querySelector('main')?.dataset.area).toBe('today')
    expect(root.querySelector('main h1')?.textContent).toBe('Heute')
  })

  it('wechselt den Bereich mit einem Klick', async () => {
    show('plan')

    areaButtons()[1]?.click()
    await settled()

    expect(pressed()?.textContent).toBe('Zeit finden')
    expect(root.querySelector('main')?.dataset.area).toBe('findTime')
  })

  it('sagt, dass der Bereich noch leer ist', () => {
    show('plan')

    expect(root.querySelector('main p')?.textContent).toContain('noch leer')
  })
})
