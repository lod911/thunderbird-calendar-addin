import { afterEach, describe, expect, it } from 'vitest'
import { type RenderedApp, renderApp } from '../../tests/support/render-app'

let app: RenderedApp
afterEach(() => app?.unmount())

const areaButtons = () => app.$$<HTMLButtonElement>('[role=group][aria-label="Bereich"] button')
const pressed = () => areaButtons().find((button) => button.getAttribute('aria-pressed') === 'true')

describe('Gerüst des Kalender-Tabs', () => {
  it('zeigt die Bereiche in der Reihenfolge Planen, Zeit finden, Heute; der Knopf zum Springen heisst «Heute anzeigen»', async () => {
    app = await renderApp()

    expect(areaButtons().map((button) => button.textContent)).toEqual([
      'Planen',
      'Zeit finden',
      'Heute',
    ])
    expect(app.text('.tb .nav-today')).toBe('Heute anzeigen')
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

    // Zuerst gibt nur der Knopf «Befehle» nach (Stufe 1)
    const commandsLabel = () =>
      getComputedStyle(app.$<HTMLElement>('.tb [data-act="commands"] .lbl') as HTMLElement).display
    expect(commandsLabel()).not.toBe('none')
    await resize(needed - 20)
    await expect.poll(commandsLabel).toBe('none')
    expect(viewLabels()).toEqual(['Text', 'Text', 'Text'])
    expect(app.$('.tb [data-act="commands"]')?.getAttribute('aria-label')).toBe('Befehle')

    await resize(needed - 150)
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

  /** Was als Titel zu lesen ist: ausgeschrieben, oder die Kurzform, die das CSS davor setzt */
  const shownTitle = () => {
    const title = app.$<HTMLElement>('.tb .ttl') as HTMLElement
    const long = title.querySelector<HTMLElement>('.long') as HTMLElement
    const short = getComputedStyle(title, '::before').content.replace(/^"|"$/g, '')
    return getComputedStyle(long).display === 'none' ? [short] : [long.textContent]
  }
  const isCut = () => {
    const title = app.$<HTMLElement>('.tb .ttl') as HTMLElement
    return title.scrollWidth > title.clientWidth
  }
  const buttonLabel = (act: string) =>
    getComputedStyle(app.$<HTMLElement>(`.tb [data-act="${act}"] .lbl`) as HTMLElement).display

  it('zeigt den Titel ausgeschrieben, solange er Platz hat', async () => {
    app = await renderApp({ width: 1600 })

    expect(shownTitle()).toEqual(['11. – 17. Januar 2027 · KW 2'])
  })

  it('kürzt den Titel auf seine Kurzform, statt ihn abzuschneiden (V131)', async () => {
    app = await renderApp({ width: 1170 })

    expect(viewLabels()).toEqual(['Symbol', 'Symbol', 'Symbol'])
    expect(shownTitle()).toEqual(['11.–17.1.2027 · KW 2'])
    expect(isCut()).toBe(false)
    expect(isOneRow()).toBe(true)
    expect(buttonLabel('new-event')).not.toBe('none')
  })

  it('zeigt zuletzt auch «Neuer Termin» und «Neue Aufgabe» nur als Symbol (V131)', async () => {
    // Halber Bildschirm von 1920 px: Fenster 960 px, davon nimmt Thunderbirds Bereichsleiste rund 50.
    // Daneben muss noch ein Knopf «Befehle» als Symbol Platz haben (rund 40 px).
    app = await renderApp({ width: 870 })

    const gear = app.$('.tb [data-act="settings"]')?.getBoundingClientRect()
    expect(gear?.right).toBeLessThanOrEqual(870)
    expect(buttonLabel('new-event')).toBe('none')
    expect(buttonLabel('new-task')).toBe('none')
    expect(app.$('.tb [data-act="new-event"]')?.getAttribute('aria-label')).toBe('Neuer Termin')
    expect(app.$('.tb [data-act="new-task"]')?.getAttribute('aria-label')).toBe('Neue Aufgabe')
    // Die Namen der Bereiche bleiben immer ausgeschrieben
    expect(areaButtons().map((button) => button.textContent)).toEqual([
      'Planen',
      'Zeit finden',
      'Heute',
    ])
    expect(isCut()).toBe(false)
    expect(isOneRow()).toBe(true)
  })

  it('zeigt «Heute anzeigen» als Symbol, wenn auch das nicht reicht (K8.3)', async () => {
    app = await renderApp({ width: 850 })

    const jump = app.$<HTMLElement>('.tb .nav-today') as HTMLElement
    expect(getComputedStyle(jump.querySelector('.lbl') as HTMLElement).display).toBe('none')
    expect(getComputedStyle(jump.querySelector('.i') as SVGElement).display).not.toBe('none')
    expect(jump.getAttribute('aria-label')).toBe('Heute anzeigen')
    expect(isCut()).toBe(false)
    expect(isOneRow()).toBe(true)
  })

  it('kehrt zur ausgeschriebenen Kopfzeile zurück, wenn wieder Platz ist', async () => {
    app = await renderApp({ width: 700 })
    // Noch schmaler endet der Titel mit «…»; die Kopfzeile bleibt eine Zeile
    expect(isCut()).toBe(true)
    expect(isOneRow()).toBe(true)

    await resize(1600)

    await expect.poll(shownTitle).toEqual(['11. – 17. Januar 2027 · KW 2'])
    expect(buttonLabel('new-event')).not.toBe('none')
    expect(viewLabels()).toEqual(['Text', 'Text', 'Text'])
  })
})
