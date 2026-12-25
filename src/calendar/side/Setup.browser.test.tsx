import { afterEach, describe, expect, it } from 'vitest'
import { calendar } from '../../../tests/support/items'
import { type RenderedApp, renderApp } from '../../../tests/support/render-app'

let app: RenderedApp
afterEach(() => app?.unmount())

const calendars = [
  calendar({ id: 'work', name: 'Arbeit', color: '#1f6feb' }),
  calendar({ id: 'home', name: 'Privat', color: '#1a7f37' }),
]
const ROW = '.side [data-section="calendars"] [data-act="setup"]'
const lines = () => app.$$('.ctx [role="menuitem"]').map((el) => el.textContent)
const press = (key: string) =>
  document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))

describe('Zeile «Kalender einrichten …» in der Seitenleiste (V177)', () => {
  it('steht unter den Kalendern und kündigt ein Menü an', async () => {
    app = await renderApp({ calendars })

    expect(app.text(ROW)).toBe('Kalender einrichten …')
    expect(app.$(ROW)?.getAttribute('aria-haspopup')).toBe('menu')
    expect(app.$(ROW)?.getAttribute('aria-expanded')).toBe('false')
    expect(app.$('.ctx')).toBeNull()
  })

  it('öffnet ein Menü mit «Neuer Kalender …» und je Kalender zwei Zeilen', async () => {
    app = await renderApp({ calendars })

    await app.click(ROW)

    expect(app.$('.ctx')?.getAttribute('aria-label')).toBe('Kalender einrichten')
    expect(lines()).toEqual([
      'Neuer Kalender …',
      'Mit Server synchronisieren',
      'Eigenschaften …',
      'Entfernen …',
      'Eigenschaften …',
      'Entfernen …',
    ])
    expect(app.$$('.ctx .lb').map((el) => el.textContent)).toEqual([
      'Kalender einrichten',
      'Arbeit',
      'Privat',
    ])
    expect(app.$(ROW)?.getAttribute('aria-expanded')).toBe('true')
    expect(document.activeElement?.textContent).toBe('Neuer Kalender …')
  })

  it('bleibt auch mit vielen Kalendern im Fenster und lässt sich dann rollen', async () => {
    const many = Array.from({ length: 30 }, (_, index) =>
      calendar({ id: `c${index}`, name: `Kalender ${index + 1}` }),
    )
    app = await renderApp({ calendars: many })

    await app.click(ROW)

    const menu = app.$('.ctx') as HTMLElement
    const box = menu.getBoundingClientRect()
    expect(box.top).toBeGreaterThanOrEqual(0)
    expect(box.bottom).toBeLessThanOrEqual(window.innerHeight)
    expect(menu.scrollHeight).toBeGreaterThan(menu.clientHeight)
    expect(lines()).toHaveLength(62)
  })

  it('lässt Thunderbird das Fenster für einen neuen Kalender öffnen', async () => {
    app = await renderApp({ calendars })
    await app.click(ROW)

    await app.click('.ctx [data-cmd="new"]')

    expect(app.setUps).toEqual([{ id: 'new' }])
    expect(app.$('.ctx')).toBeNull()
    expect(document.activeElement).toBe(app.$(ROW))
  })

  it('nennt Thunderbird den Kalender für Eigenschaften und Entfernen', async () => {
    app = await renderApp({ calendars })

    await app.click(ROW)
    await app.click('.ctx [data-cmd="properties"][data-calendar="home"]')
    await app.click(ROW)
    await app.click('.ctx [data-cmd="remove"][data-calendar="work"]')

    expect(app.setUps).toEqual([
      { id: 'properties', calendarId: 'home' },
      { id: 'remove', calendarId: 'work' },
    ])
  })

  it('schliesst das Menü mit Escape und gibt den Fokus zurück', async () => {
    app = await renderApp({ calendars })
    await app.click(ROW)

    press('Escape')
    await app.settled()

    expect(app.$('.ctx')).toBeNull()
    expect(app.setUps).toEqual([])
    expect(document.activeElement).toBe(app.$(ROW))
  })

  it('wandert mit den Pfeiltasten durch die Zeilen', async () => {
    app = await renderApp({ calendars })
    await app.click(ROW)

    press('ArrowDown')
    expect(document.activeElement?.getAttribute('data-cmd')).toBe('refresh')
    press('ArrowDown')
    expect(document.activeElement?.getAttribute('data-cmd')).toBe('properties')
    press('End')
    expect(document.activeElement?.getAttribute('data-calendar')).toBe('home')
    expect(document.activeElement?.getAttribute('data-cmd')).toBe('remove')
  })

  it('meldet, wenn Thunderbird das Fenster nicht öffnen kann', async () => {
    app = await renderApp({ calendars, setUpError: 'Den Kalender gibt es nicht mehr.' })
    await app.click(ROW)

    await app.click('.ctx [data-cmd="properties"][data-calendar="home"]')

    expect(app.text('.toast .msg')).toBe(
      'Thunderbirds Fenster liess sich nicht öffnen. (Den Kalender gibt es nicht mehr.)',
    )
  })

  it('gleicht mit «Mit Server synchronisieren» alle Kalender ab und sagt, dass es läuft (V193)', async () => {
    app = await renderApp({ calendars, refreshed: 2 })
    await app.click(ROW)

    await app.click('.ctx [data-cmd="refresh"]')

    expect(app.setUps).toEqual([{ id: 'refresh' }])
    expect(app.text('.toast .msg')).toBe('Die Synchronisation läuft.')
    expect(app.$('.toast')?.classList.contains('bad')).toBe(false)
  })

  it('sagt, wenn kein Kalender auf einem Server liegt', async () => {
    app = await renderApp({ calendars, refreshed: 0 })
    await app.click(ROW)

    await app.click('.ctx [data-cmd="refresh"]')

    expect(app.text('.toast .msg')).toBe(
      'Es gibt nichts zu synchronisieren: Kein Kalender liegt auf einem Server.',
    )
  })

  it('meldet, wenn der Abgleich nicht startet', async () => {
    app = await renderApp({ calendars, setUpError: 'Thunderbird arbeitet offline.' })
    await app.click(ROW)

    await app.click('.ctx [data-cmd="refresh"]')

    expect(app.text('.toast .msg')).toBe(
      'Die Synchronisation liess sich nicht starten. (Thunderbird arbeitet offline.)',
    )
  })

  it('zeigt die Zeile nicht, wo sich nichts einrichten lässt', async () => {
    app = await renderApp({ calendars, setUp: false })

    expect(app.$(ROW)).toBeNull()
  })
})
