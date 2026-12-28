import { afterEach, describe, expect, it } from 'vitest'
import { item } from '../../../tests/support/items'
import { at, type RenderedApp, renderApp } from '../../../tests/support/render-app'

let app: RenderedApp
afterEach(() => app?.unmount())

const event = (day: number, hour = 9) => item({ startMs: at(day, hour), endMs: at(day, hour + 1) })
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

  it('nennt links die Kalenderwochen, jede nur in ihrem Monat (K15.4)', async () => {
    app = await renderApp({ settings: { miniMonths: 2 } })

    const weeks = app
      .$$('.mini .mg')
      .map((month) => [...month.querySelectorAll('.kw')].map((el) => el.textContent))
    // Der 1. Februar 2027 ist ein Montag: Dieser Monat hat genau vier Wochen
    expect(weeks).toEqual([
      ['53', '1', '2', '3', '4'],
      ['5', '6', '7', '8'],
    ])
    expect(app.$('.mini .kw')?.title).toBe('Kalenderwoche 53')
    // Die Woche steht in der Zeile ihrer Tage, links davon
    const box = (el: HTMLElement | null | undefined) => el?.getBoundingClientRect()
    const [week, monday] = [box(app.$$('.mini .kw')[2]), box(miniDay('2027-01-11'))]
    const middle = (rect: DOMRect | undefined) => (rect ? rect.top + rect.height / 2 : 0)
    expect(middle(week)).toBeCloseTo(middle(monday), 0)
    expect(week?.right).toBeLessThanOrEqual(monday?.left ?? 0)
  })

  it('zeigt ohne die Einstellung keine Kalenderwochen (K15.4)', async () => {
    app = await renderApp({ settings: { miniWeekNumbers: false } })

    expect(app.$('.mini .kw')).toBeNull()
    expect(miniDay('2027-01-11')?.getBoundingClientRect().left).toBeCloseTo(
      app.$('.mini .mw')?.getBoundingClientRect().left ?? 0,
      0,
    )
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

// Die Aufgabenliste steht seit K8.4 rechts: siehe TaskList.browser.test.tsx
