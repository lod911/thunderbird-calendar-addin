import { afterEach, describe, expect, it } from 'vitest'
import { type RenderedApp, renderApp } from '../../../tests/support/render-app'

const MAIL_ID = 'mail-addin@lod911'
const DIALOG = '[role="dialog"].setd'

let app: RenderedApp

afterEach(() => app?.unmount())

describe('Tab «Einstellungen» (Schraubenschlüssel der Add-on-Verwaltung)', () => {
  it('zeigt nur den Dialog, ohne Kalender dahinter', async () => {
    app = await renderApp({ settingsPage: true })
    expect(app.$$(DIALOG)).toHaveLength(1)
    expect(app.$('.lsd')?.classList.contains('page')).toBe(true)
    expect(app.$('.tb')).toBeNull()
    expect(app.$('.area')).toBeNull()
  })

  it('stellt Linus-Kalender zuoberst, darunter die anderen Add-ins', async () => {
    app = await renderApp({
      settingsPage: true,
      siblings: {
        [MAIL_ID]: {
          name: 'Linus-Editor',
          sections: [{ id: 'text', title: 'Text', fields: [] }],
        },
      },
    })
    await expect
      .poll(() => app.$$(`${DIALOG} .setn .grp`).map((group) => group.textContent))
      .toEqual(['Linus-Kalender', 'Linus-Editor'])
    expect(app.text(`${DIALOG} [role="tab"][aria-selected="true"]`)).toBe('Allgemein')
  })

  it('ändert eine Einstellung wie der Dialog im Kalender-Tab', async () => {
    app = await renderApp({ settingsPage: true })
    const select = app.$<HTMLSelectElement>(`${DIALOG} select[data-k="startView"]`)
    if (!select) throw new Error('Auswahl «Startansicht» fehlt')
    select.value = 'month'
    select.dispatchEvent(new Event('change', { bubbles: true }))
    await app.settled()
    expect(app.settings().startView).toBe('month')
  })

  it('schliesst den Tab mit «Schliessen» und mit Escape, nicht mit einem Klick daneben', async () => {
    app = await renderApp({ settingsPage: true })
    app.$('.lsd')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    expect(app.settingsClosed()).toBe(0)
    await app.click(`${DIALOG} .shead .ib`)
    expect(app.settingsClosed()).toBe(1)
    app.$(DIALOG)?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(app.settingsClosed()).toBe(2)
  })
})
