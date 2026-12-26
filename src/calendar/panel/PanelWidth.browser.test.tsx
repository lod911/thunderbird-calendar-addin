import { afterEach, describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import { item } from '../../../tests/support/items'
import { moveTo, type Point, press, release } from '../../../tests/support/pointer'
import { type AppOptions, at, type RenderedApp, renderApp } from '../../../tests/support/render-app'

let app: RenderedApp
afterEach(() => app?.unmount())

const element = (selector: string): HTMLElement => {
  const found = app.$(selector)
  if (!found) throw new Error(`Nicht gefunden: ${selector}`)
  return found
}
const meeting = () =>
  item({ id: 'sitzung', title: 'Sitzung', startMs: at(12, 9), endMs: at(12, 10) })
const chore = () =>
  item({ id: 'belege', type: 'task', title: 'Belege', startMs: at(12, 8), endMs: at(12, 8, 30) })

const grip = () => element('.panel .prz')
const width = () => Math.round(element('.panel').getBoundingClientRect().width)
const value = () => Number(grip().getAttribute('aria-valuenow'))

async function openMeeting(options: AppOptions = {}): Promise<void> {
  app = await renderApp({ items: [meeting()], width: 1800, ...options })
  release(press(element('[data-item="sitzung"]')))
  await app.settled()
}
/** Zieht den Griff um so viele Pixel nach rechts (nach links: negativ), ohne loszulassen */
async function pull(by: number): Promise<Point> {
  const from = press(grip(), { x: 2, y: 60 })
  moveTo({ x: from.x + by / 2, y: from.y })
  const to = { x: from.x + by, y: from.y }
  moveTo(to)
  await app.settled()
  return to
}
async function drag(by: number): Promise<void> {
  release(await pull(by))
  await app.settled()
}
async function key(name: string): Promise<void> {
  grip().dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }))
  await app.settled()
}
/** Stellt auch das Fenster des Browsers so breit, damit die Regeln für schmale Fenster greifen */
async function inWindow(windowWidth: number, run: () => Promise<void>, options: AppOptions = {}) {
  const before = { width: window.innerWidth, height: window.innerHeight }
  await page.viewport(windowWidth, 800)
  try {
    await openMeeting({ width: windowWidth, ...options })
    await run()
  } finally {
    await page.viewport(before.width, before.height)
  }
}

describe('Breite des seitlichen Felds (K12.5)', () => {
  it('hat an der linken Kante einen Griff, der seine Breite und ihre Grenzen nennt', async () => {
    await openMeeting()

    expect(width()).toBe(372)
    expect(grip().getAttribute('role')).toBe('separator')
    expect(grip().getAttribute('aria-orientation')).toBe('vertical')
    expect(grip().getAttribute('aria-label')).toBe('Breite des Felds')
    expect(grip().tabIndex).toBe(0)
    expect(value()).toBe(372)
    expect(grip().getAttribute('aria-valuemin')).toBe('300')
    expect(grip().getAttribute('aria-valuemax')).toBe('760')
    const edge = element('.panel').getBoundingClientRect().left
    const box = grip().getBoundingClientRect()
    expect(box.left).toBeLessThanOrEqual(edge)
    expect(box.right).toBeGreaterThan(edge)
  })

  it('wird beim Ziehen nach links breiter und merkt die Breite erst beim Loslassen', async () => {
    await openMeeting()

    const to = await pull(-100)
    expect(width()).toBe(472)
    expect(value()).toBe(472)
    expect(app.settings().panelWidth).toBe(372)

    release(to)
    await app.settled()
    expect(width()).toBe(472)
    expect(app.settings().panelWidth).toBe(472)
  })

  it('wird beim Ziehen nach rechts schmaler, aber nie schmaler als 300 Pixel', async () => {
    await openMeeting()

    await drag(40)
    expect(width()).toBe(332)

    await drag(400)
    expect(width()).toBe(300)
    expect(app.settings().panelWidth).toBe(300)
  })

  it('wird nie breiter als 760 Pixel', async () => {
    await openMeeting()

    await drag(-900)

    expect(width()).toBe(760)
    expect(app.settings().panelWidth).toBe(760)
  })

  it('lässt der Ansicht daneben 480 Pixel', async () => {
    await inWindow(1200, async () => {
      await drag(-900)

      expect(width()).toBe(1200 - 480)
      expect(app.settings().panelWidth).toBe(720)
    })
  })

  it('darf im schmalen Fenster, wo es über der Ansicht liegt, die ganze Breite nehmen', async () => {
    await inWindow(700, async () => {
      expect(width()).toBe(372)

      await drag(-900)

      expect(width()).toBe(700)
    })
  })

  it('bleibt im schmalen Fenster im Fenster, auch wenn eine grössere Breite gemerkt ist', async () => {
    await inWindow(
      600,
      async () => {
        expect(width()).toBe(600)
        expect(app.settings().panelWidth).toBe(760)
      },
      { settings: { panelWidth: 760 } },
    )
  })

  it('bleibt neben der Ansicht schmaler als gemerkt, wenn das Fenster dafür zu schmal ist', async () => {
    await inWindow(
      1200,
      async () => {
        expect(width()).toBe(1200 - 480)
        // Von dort aus zieht es sich weiter, ohne toten Weg
        await drag(20)
        expect(width()).toBe(700)
      },
      { settings: { panelWidth: 760 } },
    )
  })

  it('geht mit Pfeil links und Pfeil rechts auf dem Griff in Schritten von 16 Pixeln', async () => {
    await openMeeting()
    grip().focus()

    await key('ArrowLeft')
    await key('ArrowLeft')
    expect(width()).toBe(404)
    expect(app.settings().panelWidth).toBe(404)

    await key('ArrowRight')
    expect(width()).toBe(388)
    expect(value()).toBe(388)
    expect(document.activeElement).toBe(grip())
    // Das Feld bleibt offen: Der Griff schluckt nur seine eigenen Tasten
    expect(app.$('.panel')).not.toBeNull()
  })

  it('stellt mit einem Doppelklick auf den Griff die Vorgabe wieder her', async () => {
    await openMeeting({ settings: { panelWidth: 520 } })
    expect(width()).toBe(520)

    grip().dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    await app.settled()

    expect(width()).toBe(372)
    expect(app.settings().panelWidth).toBe(372)
  })

  it('lässt beim Ziehen den Eintrag, wie er ist: Das Feld bleibt offen, nichts wird gespeichert', async () => {
    await openMeeting()

    await drag(-60)

    expect(app.$<HTMLInputElement>('.panel input.ttl')?.value).toBe('Sitzung')
    expect(app.source.callsOf('modifyItem')).toEqual([])
    expect(document.body.classList.contains('resizing')).toBe(false)
  })

  it('gilt auch im Tab «Linus-Aufgaben»: dieselbe gemerkte Breite, derselbe Griff', async () => {
    app = await renderApp({
      items: [chore()],
      width: 1800,
      tasksTab: {},
      settings: { panelWidth: 440 },
    })
    await app.click('.ttable tr.trow[data-id="belege"] td[data-col="title"]')
    expect(width()).toBe(440)

    await drag(-60)

    expect(width()).toBe(500)
    expect(app.settings().panelWidth).toBe(500)
  })

  it('hat im kleinen Fenster bei der Mail keinen Griff: Dort ist das Feld das ganze Fenster', async () => {
    app = await renderApp({
      width: 520,
      height: 760,
      fromMail: {
        source: {
          messageId: 'offerte-17@example.com',
          subject: 'Offerte Umbau',
          from: 'Petra Keller <petra.keller@example.com>',
          sentMs: at(11, 16, 5),
          text: 'Guten Tag',
          attachments: [],
        },
        type: 'task',
      },
    })

    expect(app.$('.panel')).not.toBeNull()
    expect(app.$('.panel .prz')).toBeNull()
  })
})
