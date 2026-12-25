// K8.3: Rechtsklick auf eine freie Stelle im Bereich Planen legt dort einen Eintrag an.
import { afterEach, describe, expect, it } from 'vitest'
import { calendar, item } from '../../../tests/support/items'
import { type AppOptions, at, type RenderedApp, renderApp } from '../../../tests/support/render-app'
import { HOUR_PX } from '../plan/items'

let app: RenderedApp
afterEach(() => app?.unmount())

const element = <T extends HTMLElement = HTMLElement>(selector: string): T => {
  const found = app.$<T>(selector)
  if (!found) throw new Error(`Nicht gefunden: ${selector}`)
  return found
}

/** Rechtsklick in ein Element; `down` Pixel unter seiner Oberkante */
async function rightClick(target: HTMLElement, down = 4): Promise<boolean> {
  const box = target.getBoundingClientRect()
  const event = new MouseEvent('contextmenu', {
    bubbles: true,
    cancelable: true,
    clientX: box.left + box.width / 2,
    clientY: box.top + down,
  })
  target.dispatchEvent(event)
  await app.settled()
  return event.defaultPrevented
}
const lines = () => app.$$<HTMLElement>('.ctx [role="menuitem"]').map((line) => line.textContent)
async function choose(label: string): Promise<void> {
  const line = app.$$<HTMLElement>('.ctx [role="menuitem"]').find((l) => l.textContent === label)
  if (!line) throw new Error(`«${label}» fehlt im Menü`)
  line.click()
  await app.settled()
}
const field = (name: string) => app.$<HTMLInputElement>(`.panel [data-f="${name}"]`)

async function shownIn(view: string, options: AppOptions = {}): Promise<void> {
  app = await renderApp(options)
  if (view !== 'week') {
    await app.click(`[role=group][aria-label="Ansicht"] button[data-view="${view}"]`)
  }
}

describe('Rechtsklick auf eine freie Stelle in der Woche', () => {
  it('bietet an der Stelle einen neuen Termin und eine neue Aufgabe an', async () => {
    await shownIn('week')

    const prevented = await rightClick(element('.tgc[data-date="2027-01-13"]'), 10.25 * HOUR_PX)

    expect(prevented).toBe(true)
    expect(app.$('.ctx')?.getAttribute('aria-label')).toBe('Mi. 13. Januar, 10:00')
    expect(lines()).toEqual(['Neuer Termin …', 'Neue Aufgabe …'])
    expect(document.activeElement?.textContent).toBe('Neuer Termin …')
  })

  it('«Neuer Termin …» öffnet das Feld mit Tag und Uhrzeit der Stelle, eine Stunde lang', async () => {
    await shownIn('week')
    await rightClick(element('.tgc[data-date="2027-01-13"]'), 14.6 * HOUR_PX)

    await choose('Neuer Termin …')

    expect(app.$('.ctx')).toBeNull()
    expect(app.text('.panel [data-f="start"]')).toBe('Mi. 13. Januar 2027')
    expect(field('startTime')?.value).toBe('14:30')
    expect(field('endTime')?.value).toBe('15:30')
    expect(field('allDay')?.checked).toBe(false)
  })

  it('«Neue Aufgabe …» öffnet das Feld für eine Aufgabe zur selben Zeit', async () => {
    await shownIn('week')
    await rightClick(element('.tgc[data-date="2027-01-14"]'), 8 * HOUR_PX + 2)

    await choose('Neue Aufgabe …')

    expect(app.text('.panel [data-f="start"]')).toBe('Do. 14. Januar 2027')
    expect(field('startTime')?.value).toBe('08:00')
    expect(app.$('.panel [data-f="estimate"]')).not.toBeNull()
  })

  it('in der Zeile «ganztägig» wird der Termin ganztägig', async () => {
    await shownIn('week', { settings: { newEventStart: 9 * 60 } })
    await rightClick(element('.wka [data-drop="allday"][data-date="2027-01-15"]'))

    expect(app.$('.ctx')?.getAttribute('aria-label')).toBe('Fr. 15. Januar, ganztägig')
    await choose('Neuer Termin …')

    expect(app.text('.panel [data-f="start"]')).toBe('Fr. 15. Januar 2027')
    expect(field('allDay')?.checked).toBe(true)
  })

  it('auf einem Eintrag bleibt es beim Menü des Eintrags', async () => {
    await shownIn('week', {
      items: [item({ id: 'sitzung', title: 'Sitzung', startMs: at(13, 10), endMs: at(13, 11) })],
    })

    await rightClick(element('[data-item="sitzung"]'))

    expect(lines()).not.toContain('Neuer Termin …')
    expect(lines().length).toBeGreaterThan(2)
  })

  it('schliesst mit Escape, ohne etwas anzulegen', async () => {
    await shownIn('week')
    await rightClick(element('.tgc[data-date="2027-01-13"]'), 10 * HOUR_PX)

    document.activeElement?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    )
    await app.settled()

    expect(app.$('.ctx')).toBeNull()
    expect(app.$('.panel')).toBeNull()
  })

  it('ohne beschreibbaren Kalender gibt es das Menü nicht', async () => {
    await shownIn('week', { calendars: [calendar({ isReadOnly: true })] })

    const prevented = await rightClick(element('.tgc[data-date="2027-01-13"]'), 10 * HOUR_PX)

    expect(prevented).toBe(false)
    expect(app.$('.ctx')).toBeNull()
  })
})

describe('Rechtsklick auf eine freie Stelle in Tagesspalten und Monat', () => {
  it('Tagesspalten: der Tag der Spalte, mit dem eingestellten Beginn', async () => {
    await shownIn('dayColumns', { settings: { newEventStart: 9 * 60 } })
    await rightClick(element('.dcol .dl[data-date="2027-01-14"]'), 30)

    expect(app.$('.ctx')?.getAttribute('aria-label')).toBe('Do. 14. Januar')
    await choose('Neuer Termin …')

    expect(app.text('.panel [data-f="start"]')).toBe('Do. 14. Januar 2027')
    expect(field('startTime')?.value).toBe('09:00')
  })

  it('Monat: der Tag der Zelle, ganztägig, solange nichts anderes eingestellt ist', async () => {
    await shownIn('month')
    await rightClick(element('.mc[data-date="2027-01-21"]'), 30)

    expect(app.$('.ctx')?.getAttribute('aria-label')).toBe('Do. 21. Januar')
    await choose('Neuer Termin …')

    expect(app.text('.panel [data-f="start"]')).toBe('Do. 21. Januar 2027')
    expect(field('allDay')?.checked).toBe(true)
  })
})
