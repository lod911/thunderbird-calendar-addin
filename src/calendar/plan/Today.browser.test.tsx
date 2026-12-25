// K8.3: «Heute» lässt den heutigen Tag kurz aufleuchten; eigene Farbe für den heutigen Tag.
import { afterEach, describe, expect, it } from 'vitest'
import { type AppOptions, type RenderedApp, renderApp } from '../../../tests/support/render-app'

let app: RenderedApp
afterEach(() => app?.unmount())

async function shownIn(view: string, options: AppOptions = {}): Promise<void> {
  app = await renderApp(options)
  if (view !== 'week') {
    await app.click(`[role=group][aria-label="Ansicht"] button[data-view="${view}"]`)
  }
}
/** Wie viele der Elemente gerade aufleuchten */
const flashing = (selector: string) =>
  app.$$(selector).filter((element) => element.getAnimations().length > 0).length
const background = (selector: string) => {
  const element = app.$(selector)
  if (!element) throw new Error(`Nicht gefunden: ${selector}`)
  return getComputedStyle(element).backgroundColor
}

describe('«Heute» lässt den heutigen Tag aufleuchten', () => {
  it('in der Woche: Kopf, Zeile «ganztägig» und Spalte des Tages', async () => {
    await shownIn('week')
    expect(flashing('.wk .today')).toBe(0)

    await app.click('.tb .nav-today')

    expect(flashing('.wkh .dh.today')).toBe(1)
    expect(flashing('.wka .adc .today')).toBe(1)
    expect(flashing('.tgc.today')).toBe(1)
    // Nur heute leuchtet
    expect(flashing('.tgc')).toBe(1)
  })

  it('in den Tagesspalten: die Spalte des Tages', async () => {
    await shownIn('dayColumns')

    await app.click('.tb .nav-today')

    expect(flashing('.dcol.today')).toBe(1)
    expect(flashing('.dcol')).toBe(1)
  })

  it('im Monat: die Zelle des Tages', async () => {
    await shownIn('month')

    await app.click('.tb .nav-today')

    expect(flashing('.mc.t')).toBe(1)
    expect(flashing('.mc')).toBe(1)
  })

  it('auch nach dem Zurückspringen aus einer anderen Woche', async () => {
    await shownIn('week')
    await app.click('.tb [aria-label="Weiter"]')
    expect(app.$('.tgc.today')).toBeNull()

    await app.click('.tb .nav-today')

    expect(flashing('.tgc.today')).toBe(1)
  })

  it('leuchtet nicht beim Öffnen und nicht beim Wechsel der Ansicht', async () => {
    await shownIn('month')
    expect(flashing('.mc.t')).toBe(0)
    await app.click('[role=group][aria-label="Ansicht"] button[data-view="week"]')
    expect(flashing('.wk .today')).toBe(0)
  })
})

describe('Eigene Farbe für den heutigen Tag', () => {
  const red = { settings: { todayColor: '#ff0000' } }

  it('ohne eigene Farbe bleibt heute, wie das Schema es vorgibt', async () => {
    await shownIn('dayColumns')
    expect(app.$<HTMLElement>('main.area')?.style.getPropertyValue('--today-color')).toBe('')
    expect(background('.dcol.today')).toBe(background('.dcol:not(.today)'))
  })

  it('hinterlegt in der Woche Zeile «ganztägig» und Spalte von heute', async () => {
    await shownIn('week', red)
    expect(app.$<HTMLElement>('main.area')?.style.getPropertyValue('--today-color')).toBe('#ff0000')
    expect(background('.tgc.today')).not.toBe(background('.tgc:not(.today)'))
    expect(background('.tgc.today')).toMatch(
      /^color\(srgb 1 0 0 \/ 0\.\d+\)$|^rgba\(255, 0, 0, 0\.\d+\)$/,
    )
    expect(background('.wka .adc .today')).toBe(background('.tgc.today'))
  })

  it('tönt auch den Kopf des Tages in der Woche (K9.2)', async () => {
    await shownIn('week', red)
    expect(background('.wkh .dh.today')).toBe(background('.tgc.today'))
    expect(background('.wkh .dh:not(.today)')).not.toBe(background('.wkh .dh.today'))
  })

  it('nimmt die eingestellte Deckkraft (K9.2)', async () => {
    await shownIn('week', { settings: { todayColor: '#ff0000', todayOpacity: 80 } })
    expect(background('.tgc.today')).toMatch(
      /^color\(srgb 1 0 0 \/ 0\.8\)$|^rgba\(255, 0, 0, 0\.8\)$/,
    )
    await app.click('[role=group][aria-label="Ansicht"] button[data-view="month"]')
    expect(background('.mc.t')).toMatch(/^color\(srgb 1 0 0 \/ 0\.8\)$|^rgba\(255, 0, 0, 0\.8\)$/)
  })

  it('stellt die Schrift auf einer kräftigen Farbe um, damit sie lesbar bleibt (K9.2)', async () => {
    const ink = (selector: string) => getComputedStyle(app.$(selector) as Element).color
    await shownIn('week', { settings: { todayColor: '#000080', todayOpacity: 90 } })
    expect(app.$<HTMLElement>('main.area')?.dataset.todayInk).toBe('light')
    expect(ink('.wkh .dh.today')).toBe('rgb(255, 255, 255)')
    app.unmount()
    await shownIn('week', { settings: { todayColor: '#000080', todayOpacity: 40 } })
    expect(app.$<HTMLElement>('main.area')?.dataset.todayInk).toBeUndefined()
    expect(ink('.wkh .dh.today')).toBe(ink('.wkh .dh:not(.today)'))
  })

  it('«Heute anzeigen» leuchtet in der eigenen Farbe auf, sonst in der Akzentfarbe (K9.2)', async () => {
    const outline = () => getComputedStyle(app.$('.tgc.today') as Element).outlineColor
    await shownIn('week', red)
    await app.click('.tb .nav-today')
    expect(outline()).toBe('rgb(255, 0, 0)')
    app.unmount()
    await shownIn('week')
    await app.click('.tb .nav-today')
    expect(outline()).not.toBe('rgb(255, 0, 0)')
    expect(flashing('.tgc.today')).toBe(1)
  })

  it('hinterlegt in den Tagesspalten die Spalte und im Monat die Zelle von heute', async () => {
    await shownIn('dayColumns', red)
    expect(background('.dcol.today')).not.toBe(background('.dcol:not(.today)'))
    await app.click('[role=group][aria-label="Ansicht"] button[data-view="month"]')
    expect(background('.mc.t')).not.toBe(background('.mc:not(.t):not(.o)'))
  })
})
