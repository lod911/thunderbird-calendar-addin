// K9.7: Dialoge und Overlays lassen sich an ihrem Kopf verschieben.
import { afterEach, describe, expect, it } from 'vitest'
import { userEvent } from 'vitest/browser'
import { item } from '../../../tests/support/items'
import { dragTo, press, release } from '../../../tests/support/pointer'
import { at, type RenderedApp, renderApp } from '../../../tests/support/render-app'

let app: RenderedApp
afterEach(() => app?.unmount())

const element = (selector: string): HTMLElement => {
  const found = app.$<HTMLElement>(selector)
  if (!found) throw new Error(`Nicht gefunden: ${selector}`)
  return found
}
const place = (selector: string) => {
  const { left, top } = element(selector).getBoundingClientRect()
  return { left: Math.round(left), top: Math.round(top) }
}
/** Zieht am Griff um `dx`, `dy` und lässt los */
async function drag(grip: string, dx: number, dy: number): Promise<void> {
  const rect = element(grip).getBoundingClientRect()
  const from = { x: rect.left + 8, y: rect.top + 6 }
  release(dragTo(element(grip), { x: from.x + dx, y: from.y + dy }))
  await app.settled()
}
const meeting = () =>
  item({ id: 'sitzung', title: 'Sitzung', startMs: at(12, 9), endMs: at(12, 10) })
async function openPanel(): Promise<void> {
  release(press(element('.blk[data-item="sitzung"]')))
  await app.settled()
}

describe('Dialoge verschieben (K9.7)', () => {
  it('verschiebt die Einstellungen am Kopf', async () => {
    app = await renderApp()
    await app.click('.tb [data-act="settings"]')
    const before = place('.setd')

    await drag('.setd .shead h2', 120, 60)

    expect(place('.setd')).toEqual({ left: before.left + 120, top: before.top + 60 })
    expect(getComputedStyle(element('.setd .shead')).cursor).toBe('move')

    // Ein zweites Mal ziehen setzt dort fort, wo der Dialog steht
    await drag('.setd .shead h2', -20, 10)
    expect(place('.setd')).toEqual({ left: before.left + 100, top: before.top + 70 })
  })

  it('zieht nicht an Knöpfen und Feldern: Sie tun weiter, was sie tun', async () => {
    app = await renderApp()
    await app.click('.tb [data-act="settings"]')
    const before = place('.setd')

    await drag('.setd .setq', 80, 80)
    expect(place('.setd')).toEqual(before)

    await drag('.setd .shead [data-act="close"]', 80, 80)
    expect(place('.setd')).toEqual(before)
    await app.click('.setd .shead [data-act="close"]')
    expect(app.$('.setd')).toBeNull()
  })

  it('lässt den Kopf im Fenster, auch wenn weit hinausgezogen wird', async () => {
    app = await renderApp()
    await app.click('.tb [data-act="settings"]')

    await drag('.setd .shead h2', -5000, -5000)
    let box = element('.setd').getBoundingClientRect()
    expect(box.top).toBeGreaterThanOrEqual(0)
    expect(box.right).toBeGreaterThanOrEqual(80)

    await drag('.setd .shead h2', 9000, 9000)
    box = element('.setd').getBoundingClientRect()
    expect(box.top).toBeLessThanOrEqual(window.innerHeight - 40)
    expect(box.left).toBeLessThanOrEqual(window.innerWidth - 80)
  })

  it('öffnet nach dem Schliessen wieder in der Mitte', async () => {
    app = await renderApp()
    await app.click('.tb [data-act="settings"]')
    const before = place('.setd')
    await drag('.setd .shead h2', 150, 90)

    await userEvent.keyboard('{Escape}')
    await app.settled()
    await app.click('.tb [data-act="settings"]')

    expect(place('.setd')).toEqual(before)
  })

  it('verschiebt das Overlay «Wann?» am Kopf; ein Klick ins Raster wählt weiter', async () => {
    app = await renderApp({ items: [meeting()] })
    await openPanel()
    element('.panel [data-f="start"]').click()
    await app.settled()
    const before = place('.pick')

    await drag('.pick .pkh b', -60, 40)

    expect(place('.pick')).toEqual({ left: before.left - 60, top: before.top + 40 })
    // Im Raster wird nicht gezogen
    await drag('.pick .pkb', 50, 50)
    expect(place('.pick')).toEqual({ left: before.left - 60, top: before.top + 40 })
    // Am Namen des Eintrags schon
    await drag('.pick .what', 60, -40)
    expect(place('.pick')).toEqual(before)
  })

  it('verschiebt den Dialog «Wiederholung» an seinem Titel', async () => {
    app = await renderApp({ items: [meeting()] })
    await openPanel()
    await app.click('.panel [data-f="repeat"]')
    const before = place('.dlg.rpt')

    await drag('.dlg.rpt h2', 70, -30)

    expect(place('.dlg.rpt')).toEqual({ left: before.left + 70, top: before.top - 30 })
  })

  it('verschiebt eine Rückfrage an ihrem Titel', async () => {
    app = await renderApp({
      items: [{ ...meeting(), repeat: 'weekly', isSeries: true, recurrenceId: 'r1' }],
    })
    await openPanel()
    await app.click('.panel [data-act="delete"]')
    const before = place('.dlg')

    await drag('.dlg h2', 40, 40)

    expect(place('.dlg')).toEqual({ left: before.left + 40, top: before.top + 40 })
  })

  it('verschiebt das Befehlsmenü an der Zeile, die sagt, worauf es wirkt', async () => {
    app = await renderApp({ items: [meeting()] })
    await app.click('.tb [data-act="commands"]')
    const before = place('.pal')

    await drag('.pal .cx', 90, 30)

    expect(place('.pal')).toEqual({ left: before.left + 90, top: before.top + 30 })
  })
})
