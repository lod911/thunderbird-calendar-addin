import { afterEach, describe, expect, it } from 'vitest'
import { item } from '../../../tests/support/items'
import { centerOf, moveTo, type Point, press, release } from '../../../tests/support/pointer'
import { at, type RenderedApp, renderApp } from '../../../tests/support/render-app'

let app: RenderedApp
afterEach(() => {
  app?.unmount()
  document.body.classList.remove('dragging')
})

const HOUR_PX = 44
const element = (selector: string): HTMLElement => {
  const found = app.$(selector) as HTMLElement | null
  if (!found) throw new Error(`Nicht gefunden: ${selector}`)
  return found
}
const modifies = () => app.source.callsOf('modifyItem').map((args) => args.slice(1))

/** Greift den Griff und zieht ihn um `by` Pixel, ohne loszulassen */
function pull(handle: string, by: Point): Point {
  const start = press(element(handle), { x: 3, y: 2 })
  const to = { x: start.x + by.x, y: start.y + by.y }
  moveTo({ x: start.x + by.x / 2, y: start.y + by.y / 2 })
  moveTo(to)
  return to
}

describe('Dauer am unteren Rand ziehen', () => {
  const meeting = () =>
    item({ id: 'sitzung', title: 'Sitzung', startMs: at(12, 9), endMs: at(12, 10) })

  it('zeigt die neue Dauer schon beim Ziehen', async () => {
    app = await renderApp({ items: [meeting()] })
    const before = element('.blk[data-item="sitzung"]').getBoundingClientRect().height

    pull('.blk[data-item="sitzung"] .rz', { x: 0, y: (45 / 60) * HOUR_PX })

    const block = element('.blk[data-item="sitzung"]')
    expect(Math.round(block.getBoundingClientRect().height - before)).toBe(33)
    expect(block.querySelector('.tm')?.textContent).toBe('09:00–10:45')
    expect(document.body.classList.contains('dragging')).toBe(true)
    expect(document.querySelector('.ghost')).toBeNull()
  })

  it('speichert das neue Ende und meldet es mit «Rückgängig»', async () => {
    app = await renderApp({ items: [meeting()] })

    release(pull('.blk[data-item="sitzung"] .rz', { x: 0, y: (45 / 60) * HOUR_PX }))
    await app.settled()

    expect(modifies()).toEqual([[{ endMs: at(12, 10, 45) }, {}]])
    expect(app.text('.toast .msg')).toBe('Dauer geändert: Di. 12. Januar, 09:00–10:45')

    await app.click('.toast [data-act="undo"]')
    expect(modifies()[1]).toEqual([{ endMs: at(12, 10) }, {}])
  })

  it('lässt mindestens eine Viertelstunde', async () => {
    app = await renderApp({ items: [meeting()] })

    release(pull('.blk[data-item="sitzung"] .rz', { x: 0, y: -3 * HOUR_PX }))
    await app.settled()

    expect(modifies()).toEqual([[{ endMs: at(12, 9, 15) }, {}]])
  })

  it('nennt bei einer Aufgabe die Dauer', async () => {
    app = await renderApp({
      items: [
        item({
          id: 'rueckruf',
          type: 'task',
          title: 'Rückruf',
          startMs: at(12, 11),
          endMs: at(12, 11, 30),
        }),
      ],
    })

    release(pull('.blk[data-item="rueckruf"] .rz', { x: 0, y: (30 / 60) * HOUR_PX }))
    await app.settled()

    expect(app.text('.toast .msg')).toBe('Dauer geändert: Di. 12. Januar, 11:00 · 1 h')
  })

  it('zeigt, welche Termine die neue Dauer überschneidet', async () => {
    app = await renderApp({
      items: [
        meeting(),
        item({ id: 'zahnarzt', title: 'Zahnarzt', startMs: at(12, 10, 30), endMs: at(12, 11) }),
      ],
    })

    const to = pull('.blk[data-item="sitzung"] .rz', { x: 0, y: HOUR_PX })

    expect(app.$('.blk[data-item="zahnarzt"]')?.classList.contains('cf')).toBe(true)
    release(to)
    await app.settled()
    expect(app.$('.blk.cf')).toBeNull()
  })

  it('ändert nichts bei einem Klick auf den Griff und wählt den Eintrag nicht', async () => {
    app = await renderApp({ items: [meeting()] })

    release(press(element('.blk[data-item="sitzung"] .rz'), { x: 3, y: 2 }))
    await app.settled()

    expect(modifies()).toEqual([])
    expect(app.$('.toast')).toBeNull()
  })

  it('bietet an schreibgeschützten Einträgen keinen Griff', async () => {
    app = await renderApp({ items: [{ ...meeting(), isReadOnly: true }] })

    expect(app.$('.blk[data-item="sitzung"] .rz')).toBeNull()
  })
})

describe('Dauer über Tage ziehen', () => {
  const fair = () =>
    item({ id: 'messe', title: 'Messe', startMs: at(13), endMs: at(14), isAllDay: true })

  it('verlängert den ganztägigen Termin bis zum Tag unter dem Zeiger', async () => {
    app = await renderApp({ items: [fair()] })
    const start = press(element('.wka .bar[data-item="messe"] .rzd'), { x: 2, y: 4 })
    const friday = centerOf(element('.wka [data-drop="allday"][data-date="2027-01-15"]'))

    moveTo({ x: (start.x + friday.x) / 2, y: friday.y })
    moveTo(friday)
    expect(element('.wka .bar[data-item="messe"]').style.gridColumn).toBe('3 / span 3')
    release(friday)
    await app.settled()

    expect(modifies()).toEqual([[{ endMs: at(16) }, {}]])
    expect(app.text('.toast .msg')).toBe('Dauer geändert: Mi. 13. Januar – Fr. 15. Januar')
  })

  it('verkürzt höchstens bis zum ersten Tag', async () => {
    app = await renderApp({ items: [{ ...fair(), endMs: at(16) }] })
    const start = press(element('.wka .bar[data-item="messe"] .rzd'), { x: 2, y: 4 })
    const monday = centerOf(element('.wka [data-drop="allday"][data-date="2027-01-11"]'))

    moveTo({ x: (start.x + monday.x) / 2, y: monday.y })
    moveTo(monday)
    release(monday)
    await app.settled()

    expect(modifies()).toEqual([[{ endMs: at(14) }, {}]])
  })
})
