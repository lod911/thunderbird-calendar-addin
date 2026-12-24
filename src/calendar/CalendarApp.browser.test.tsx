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

describe('Kopfzeile bleibt eine Zeile (V124)', () => {
  const header = () => app.$<HTMLElement>('.tb') as HTMLElement
  const viewLabels = () =>
    app
      .$$<HTMLElement>('.tb [data-view] .lbl')
      .map((label) => (getComputedStyle(label).display === 'none' ? 'Symbol' : 'Text'))
  async function resize(width: number): Promise<void> {
    app.root.style.width = `${width}px`
    await app.settled()
  }
  const isOneRow = () => header().offsetHeight < 60 && header().scrollWidth <= header().clientWidth

  it('schreibt die Ansichten aus, solange alles Platz hat', async () => {
    app = await renderApp({ width: 1600 })

    expect(viewLabels()).toEqual(['Text', 'Text', 'Text'])
    expect(isOneRow()).toBe(true)
  })

  it('zeigt die Ansichten erst als Symbole, wenn es wirklich nicht mehr passt', async () => {
    app = await renderApp({ width: 1600 })
    // So breit ist die Kopfzeile ausgeschrieben; der Abstandhalter vor dem Regler-Symbol braucht
    // selbst keinen Platz
    const needed = [...header().children].reduce((sum, child) => {
      const style = getComputedStyle(child)
      const margins = Number.parseFloat(style.marginLeft) + Number.parseFloat(style.marginRight)
      const width = child.classList.contains('sp') ? 0 : (child as HTMLElement).offsetWidth
      return sum + width + margins + 8
    }, 24)

    // Gemessen wird, wenn der Browser die neue Breite meldet; das kann einen Augenblick dauern
    await resize(needed + 40)
    await expect.poll(viewLabels).toEqual(['Text', 'Text', 'Text'])

    await resize(needed - 60)
    await expect.poll(viewLabels).toEqual(['Symbol', 'Symbol', 'Symbol'])
    expect(app.text('.tb [data-act="new-event"]')).toBe('Neuer Termin')
    expect(app.text('.tb [data-act="new-task"]')).toBe('Neue Aufgabe')
    expect(areaButtons().map((button) => button.textContent)).toEqual([
      'Planen',
      'Zeit finden',
      'Heute',
    ])
    expect(app.$('.tb [data-view="week"]')?.getAttribute('title')).toBe('Woche')
    expect(isOneRow()).toBe(true)

    await resize(needed + 40)
    await expect.poll(viewLabels).toEqual(['Text', 'Text', 'Text'])
  })

  it('bricht auch in einem schmalen Fenster nicht um', async () => {
    app = await renderApp({ width: 900 })

    expect(viewLabels()).toEqual(['Symbol', 'Symbol', 'Symbol'])
    expect(isOneRow()).toBe(true)
    // Zuletzt gibt der Titel nach und wird gekürzt
    const title = app.$<HTMLElement>('.tb .ttl') as HTMLElement
    expect(title.scrollWidth).toBeGreaterThan(title.clientWidth)
  })
})
