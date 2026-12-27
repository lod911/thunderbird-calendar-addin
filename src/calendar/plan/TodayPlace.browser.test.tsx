// R8, R9: Wo heute in Woche und Tagesspalten steht, und wohin die Pfeile von dort führen.
import { afterEach, describe, expect, it } from 'vitest'
import { NOW, type RenderedApp, renderApp } from '../../../tests/support/render-app'
import type { Settings } from '../../core/settings/settings'

let app: RenderedApp
afterEach(() => app?.unmount())

const PLACES: Partial<Settings> = { weekShows: 'center', dayColumnsShows: 'left' }
const COLUMNS = { week: '.tgc', dayColumns: '.dcol' }
/** Die wievielte Spalte heute ist; -1: heute ist nicht zu sehen */
const todayAt = (view: keyof typeof COLUMNS) =>
  app.$$(COLUMNS[view]).findIndex((column) => column.classList.contains('today'))
const open = (view: string) =>
  app.click(`[role=group][aria-label="Ansicht"] button[data-view="${view}"]`)
const title = () => app.$('.ttl .long')?.textContent

describe('Woche und Tagesspalten je mit eigener Lage', () => {
  it('beginnen in der Lage aus den Einstellungen', async () => {
    expect(new Date(NOW).getDay()).toBe(2)
    app = await renderApp({ settings: PLACES })
    expect(todayAt('week')).toBe(3)
    expect(title()).toBe('9. – 15. Januar 2027 · KW 1/2')

    await open('dayColumns')
    expect(todayAt('dayColumns')).toBe(0)
  })

  it('«Mo bis So» zeigt die Kalenderwoche', async () => {
    app = await renderApp({ settings: { weekShows: 'monday' } })
    expect(todayAt('week')).toBe(1)
    expect(title()).toBe('11. – 17. Januar 2027 · KW 2')
  })

  it('die Pfeile springen zur Kalenderwoche, «Heute» stellt die Lage wieder her', async () => {
    app = await renderApp({ settings: PLACES })
    await app.click('.tb [aria-label="Weiter"]')
    expect(title()).toBe('11. – 17. Januar 2027 · KW 2')
    await app.click('.tb [aria-label="Weiter"]')
    expect(title()).toBe('18. – 24. Januar 2027 · KW 3')

    await app.click('.tb .nav-today')
    expect(todayAt('week')).toBe(3)
  })
})
