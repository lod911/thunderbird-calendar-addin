import { afterEach, describe, expect, it } from 'vitest'
import { calendar, item } from '../../../tests/support/items'
import { at, type RenderedApp, renderApp } from '../../../tests/support/render-app'

let app: RenderedApp
afterEach(() => app?.unmount())

const event = (day: number, hour = 9) => item({ startMs: at(day, hour), endMs: at(day, hour + 1) })
const task = (fields: Parameters<typeof item>[0]) => item({ type: 'task', ...fields })
const miniDay = (date: string) => app.$(`.mini .md[data-date="${date}"]`)

describe('Monatsleiste', () => {
  it('zeigt zwei Monate ab dem Monat der gezeigten Woche', async () => {
    app = await renderApp()

    expect(app.text('.mini .mh b')).toBe('Januar 2027')
    expect(app.$$('.mini .mg').length).toBe(2)
    expect(app.$$('.mini .mt').map((el) => el.textContent)).toEqual(['Februar 2027'])
    const first = [...(app.$('.mini .mg')?.querySelectorAll('.mw') ?? [])]
    expect(first.map((el) => el.textContent)).toEqual(['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'])
  })

  it('markiert heute und die gezeigte Woche', async () => {
    app = await renderApp()

    expect(app.$$('.mini .md.t').map((el) => el.textContent)).toEqual(['12'])
    expect(app.$$('.mini .md.w').map((el) => el.textContent)).toEqual([
      '11',
      '12',
      '13',
      '14',
      '15',
      '16',
      '17',
    ])
  })

  it('färbt Tage nach der Zahl ihrer Termine: keine, wenige, viele', async () => {
    app = await renderApp({
      items: [event(13), event(14, 8), event(14, 10), event(14, 13), event(32 + 9)],
    })

    expect(miniDay('2027-01-12')?.className).not.toMatch(/\bh[12]\b/)
    expect(miniDay('2027-01-13')?.classList.contains('h1')).toBe(true)
    expect(miniDay('2027-01-13')?.getAttribute('title')).toBe('1 Termin')
    expect(miniDay('2027-01-14')?.classList.contains('h2')).toBe(true)
    expect(miniDay('2027-01-14')?.getAttribute('title')).toBe('3 Termine')
    // Der zweite Monat liegt ausserhalb der gezeigten Woche und wird eigens gelesen
    expect(miniDay('2027-02-10')?.classList.contains('h1')).toBe(true)
    expect(app.$$('.mini .leg span').map((el) => el.textContent?.trim())).toEqual(
      expect.arrayContaining(['keine', 'wenige', 'viele Termine']),
    )
  })

  it('zeigt mit «+» und «−» ein bis vier Monate und merkt sich die Zahl', async () => {
    app = await renderApp({ settings: { miniMonths: 3 } })
    const more = '.mini [aria-label="Mehr Monate zeigen"]'
    const fewer = '.mini [aria-label="Weniger Monate zeigen"]'
    expect(app.$$('.mini .mg').length).toBe(3)

    await app.click(more)

    expect(app.$$('.mini .mg').length).toBe(4)
    expect(app.settings().miniMonths).toBe(4)
    expect((app.$(more) as HTMLButtonElement).disabled).toBe(true)

    await app.click(fewer)
    await app.click(fewer)
    await app.click(fewer)

    expect(app.$$('.mini .mg').length).toBe(1)
    expect((app.$(fewer) as HTMLButtonElement).disabled).toBe(true)
    // Steht nur ein Monat da, füllen die Tage der Nachbarmonate die Zeilen
    expect(miniDay('2026-12-28')?.classList.contains('o')).toBe(true)
  })

  it('springt mit einem Klick auf einen Tag in dessen Woche', async () => {
    app = await renderApp()

    await app.click('.mini .md[data-date="2027-02-10"]')

    expect(app.text('.tb .ttl')).toBe('8. – 14. Februar 2027 · KW 6')
    expect(app.text('.mini .mh b')).toBe('Februar 2027')
  })

  it('blättert mit den Pfeilen der Monatsleiste um einen Monat', async () => {
    app = await renderApp()

    await app.click('.mini [aria-label="Nächster Monat"]')
    expect(app.text('.mini .mh b')).toBe('Februar 2027')

    await app.click('.mini [aria-label="Voriger Monat"]')
    await app.click('.mini [aria-label="Voriger Monat"]')
    expect(app.text('.mini .mh b')).toBe('Dezember 2026')
  })
})

describe('Seitenleiste', () => {
  it('lässt sich aus- und wieder einblenden und merkt sich das', async () => {
    app = await renderApp()
    const toggle = '.tb [aria-label="Seitenleiste ein- oder ausblenden"]'
    expect(app.$('.side')).not.toBeNull()

    await app.click(toggle)

    expect(app.$('.side')).toBeNull()
    expect(app.settings().sidebarShown).toBe(false)

    await app.click(toggle)
    expect(app.$('.side')).not.toBeNull()
  })

  it('bleibt ausgeblendet, wenn das so gespeichert ist', async () => {
    app = await renderApp({ settings: { sidebarShown: false } })

    expect(app.$('.side')).toBeNull()
    expect(app.$('.wk')).not.toBeNull()
  })
})

describe('Aufgabenliste', () => {
  const calendars = [calendar({ id: 'work', name: 'Arbeit' })]

  it('führt ungeplante Aufgaben mit ihrer Zahl, erledigte nicht', async () => {
    app = await renderApp({
      calendars,
      items: [
        task({ id: 'a', title: 'Angebot prüfen', startMs: null, endMs: null }),
        task({ id: 'b', title: 'Belege ordnen', startMs: null, endMs: null }),
        task({ id: 'c', title: 'Erledigt', startMs: null, endMs: null, isCompleted: true }),
        task({ id: 'd', title: 'Geplant', startMs: at(13, 9), endMs: at(13, 10) }),
      ],
    })

    const open = app.$('.side [data-section="unscheduled"]')
    expect(open?.querySelector('h3')?.textContent).toBe('Ungeplante Aufgaben')
    expect(open?.querySelector('.cnt')?.textContent).toBe('2')
    expect(
      [...(open?.querySelectorAll('.bl[data-drop="backlog"] .card .bt') ?? [])].map(
        (el) => el.textContent,
      ),
    ).toEqual(['Angebot prüfen', 'Belege ordnen'])
    expect(open?.querySelector('.card .cal')?.textContent).toBe('Arbeit')
    expect(open?.querySelector('.card .cb')).not.toBeNull()
  })

  it('sagt, wenn alles eingeplant ist', async () => {
    app = await renderApp({ calendars })

    expect(app.text('.side [data-section="unscheduled"] .empty')).toBe(
      'Alles eingeplant. Zieh eine Aufgabe hierher, um sie wieder ungeplant zu machen.',
    )
    expect(app.$('.side [data-section="overdue"]')).toBeNull()
  })

  it('führt überfällige Aufgaben eigens und nennt ihren Tag in Rot', async () => {
    app = await renderApp({
      calendars,
      items: [
        task({ id: 'alt', title: 'Mahnung', startMs: at(11, 11), endMs: at(11, 11, 15) }),
        task({ id: 'heute', title: 'Heute fällig', startMs: at(12, 8), endMs: at(12, 9) }),
      ],
    })

    const overdue = app.$('.side [data-section="overdue"]')
    expect(overdue?.querySelector('h3.late')?.textContent).toBe('Überfällig')
    expect(overdue?.querySelector('.cnt')?.textContent).toBe('1')
    expect(overdue?.querySelector('.card .bt')?.textContent).toBe('Mahnung')
    expect(overdue?.querySelector('.card .tm.late')?.textContent).toBe(
      'Mo. 11. Januar, 11:00 · 15 Min',
    )
  })
})
