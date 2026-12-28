import { afterEach, describe, expect, it } from 'vitest'
import { item } from '../../../tests/support/items'
import { at, type RenderedApp, renderApp } from '../../../tests/support/render-app'

let app: RenderedApp
afterEach(() => app?.unmount())

async function wheel(selector: string, init: WheelEventInit): Promise<boolean> {
  const target = app.$(selector)
  if (!target) throw new Error(`Nicht gefunden: ${selector}`)
  const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init })
  target.dispatchEvent(event)
  await app.settled()
  return event.defaultPrevented
}
const dayHeads = () => app.$$('.wkh .dh').map((el: Element) => el.textContent)

describe('Scrollen in der Woche', () => {
  it('wandert mit Shift und Mausrad tageweise weiter', async () => {
    app = await renderApp({ settings: { dayMonthName: false } })

    const handled = await wheel('.tgs', { deltaY: 100, shiftKey: true })

    expect(handled).toBe(true)
    expect(dayHeads()[0]).toBe('Di12')
    expect(app.text('.tb .ttl')).toBe('12. – 18. Januar 2027 · KW 2/3')

    await wheel('.tgs', { deltaY: -100, shiftKey: true })
    await wheel('.tgs', { deltaY: -100, shiftKey: true })
    expect(dayHeads()[0]).toBe('So10')
  })

  it('versteht auch das seitliche Rad, das Firefox bei Shift meldet', async () => {
    app = await renderApp({ settings: { dayMonthName: false } })

    await wheel('.tgs', { deltaX: 100, shiftKey: true })

    expect(dayHeads()[0]).toBe('Di12')
  })

  it('lässt das Rad allein die Uhrzeit scrollen', async () => {
    app = await renderApp({ settings: { dayMonthName: false } })

    const handled = await wheel('.tgs', { deltaY: 100 })

    expect(handled).toBe(false)
    expect(dayHeads()[0]).toBe('Mo11')
  })

  it('rastet mit den Pfeilen wieder auf Montag ein', async () => {
    app = await renderApp({ settings: { dayMonthName: false } })
    await wheel('.tgs', { deltaY: 100, shiftKey: true })
    await wheel('.tgs', { deltaY: 100, shiftKey: true })

    await app.click('.tb [aria-label="Weiter"]')
    expect(dayHeads()[0]).toBe('Mo18')

    await wheel('.tgs', { deltaY: 100, shiftKey: true })
    await app.click('.tb [aria-label="Zurück"]')
    expect(dayHeads()[0]).toBe('Mo18')

    await app.click('.tb [aria-label="Zurück"]')
    expect(dayHeads()[0]).toBe('Mo11')
  })

  it('wandert auch in den Tagesspalten tageweise', async () => {
    app = await renderApp({ settings: { startView: 'dayColumns' } })

    await wheel('.board', { deltaY: 100, shiftKey: true })

    expect(app.text('.dcol .dhd b')).toBe('Dienstag, 12. Januar 2027')
  })
})

describe('Scrollen im Monat', () => {
  const firstDay = () => app.$('.mow .mc')?.getAttribute('data-date')

  it('läuft mit dem Mausrad wochenweise weiter durchs Jahr', async () => {
    app = await renderApp({
      settings: { startView: 'month' },
      items: [item({ id: 'spaet', startMs: at(32 + 3, 9), endMs: at(32 + 3, 10) })],
    })
    expect(firstDay()).toBe('2026-12-28')

    const handled = await wheel('.mows', { deltaY: 100 })

    expect(handled).toBe(true)
    expect(firstDay()).toBe('2027-01-04')
    expect(app.$$('.mow').length).toBe(5)
    expect(app.text('.tb .ttl')).toBe('Januar 2027')
    // Die neu sichtbare Woche (1. bis 7. Februar) ist gelesen
    expect(app.$('.bar[data-item="spaet"]')).not.toBeNull()
  })

  it('nennt im Titel den Monat, von dem am meisten zu sehen ist', async () => {
    app = await renderApp({ settings: { startView: 'month' } })

    await wheel('.mows', { deltaY: 100 })
    await wheel('.mows', { deltaY: 100 })
    await wheel('.mows', { deltaY: 100 })

    expect(firstDay()).toBe('2027-01-18')
    expect(app.text('.tb .ttl')).toBe('Februar 2027')
    expect(app.$('.mc[data-date="2027-01-18"]')?.classList.contains('o')).toBe(true)
    expect(app.$('.mc[data-date="2027-02-01"]')?.classList.contains('o')).toBe(false)
  })

  it('läuft mit dem Rad nach oben zurück', async () => {
    app = await renderApp({ settings: { startView: 'month' } })

    await wheel('.mows', { deltaY: -100 })

    expect(firstDay()).toBe('2026-12-21')
  })

  it('lässt das Rad über dem Feld des Eintrags die Vorschläge zu «Ort» scrollen', async () => {
    app = await renderApp({
      settings: { startView: 'month' },
      places: { local: [{ text: 'Sitzungszimmer Nord', source: 'used' }], online: [] },
    })
    await app.click('[data-act="new-event"]')
    const field = app.$<HTMLInputElement>('.panel [data-f="location"]')
    if (!field) throw new Error('Feld «Ort» fehlt')
    field.focus()
    field.value = 'sitz'
    field.dispatchEvent(new InputEvent('input', { bubbles: true }))
    await app.settled()

    const handled = await wheel('.panel .places .pl', { deltaY: 100 })

    expect(handled).toBe(false)
    expect(firstDay()).toBe('2026-12-28')
  })

  it('zeigt mit den Pfeilen wieder ganze Monate', async () => {
    app = await renderApp({ settings: { startView: 'month' } })
    await wheel('.mows', { deltaY: 100 })

    await app.click('.tb [aria-label="Weiter"]')

    expect(app.text('.tb .ttl')).toBe('Februar 2027')
    expect(firstDay()).toBe('2027-02-01')
    expect(app.$$('.mow').length).toBe(4)
  })
})
