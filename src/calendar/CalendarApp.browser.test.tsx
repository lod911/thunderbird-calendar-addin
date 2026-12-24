import { afterEach, describe, expect, it } from 'vitest'
import { type RenderedApp, renderApp } from '../../tests/support/render-app'

let app: RenderedApp
afterEach(() => app?.unmount())

const areaButtons = () => app.$$<HTMLButtonElement>('[role=group][aria-label="Bereich"] button')
const pressed = () => areaButtons().find((button) => button.getAttribute('aria-pressed') === 'true')

describe('Gerüst des Kalender-Tabs', () => {
  it('zeigt die Bereiche in der Reihenfolge Planen, Zeit finden, Heute', async () => {
    app = await renderApp()

    expect(areaButtons().map((button) => button.textContent)).toEqual([
      'Planen',
      'Zeit finden',
      'Heute',
    ])
  })

  it('trennt den Bereich «Heute» sichtbar vom Knopf, der zu heute springt (V111)', async () => {
    app = await renderApp()

    const jump = app.$('.tb .nav-today')
    expect(jump?.getAttribute('title')).toBe('Zu heute springen')
    expect(jump?.previousElementSibling?.classList.contains('tbsep')).toBe(true)
    expect(jump?.previousElementSibling?.previousElementSibling?.getAttribute('aria-label')).toBe(
      'Bereich',
    )
  })

  it('öffnet den eingestellten Startbereich', async () => {
    app = await renderApp({ settings: { startArea: 'today' } })

    expect(pressed()?.textContent).toBe('Heute')
    expect(app.$('main')?.dataset.area).toBe('today')
  })

  it('wechselt den Bereich mit einem Klick', async () => {
    app = await renderApp()

    areaButtons()[1]?.click()
    await app.settled()

    expect(pressed()?.textContent).toBe('Zeit finden')
    expect(app.$('main')?.dataset.area).toBe('findTime')
  })
})
