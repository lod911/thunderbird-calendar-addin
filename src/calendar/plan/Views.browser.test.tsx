import { afterEach, describe, expect, it } from 'vitest'
import { calendar, item } from '../../../tests/support/items'
import { at, type RenderedApp, renderApp } from '../../../tests/support/render-app'

let app: RenderedApp
afterEach(() => app?.unmount())

const view = (name: string) =>
  app.click(`[role=group][aria-label="Ansicht"] button[data-view="${name}"]`)
const allDay = (id: string, from: number, to: number) =>
  item({ id, title: id, startMs: at(from), endMs: at(to), isAllDay: true })

describe('Ansichten im Bereich Planen', () => {
  it('bietet Tagesspalten, Woche und Monat und beginnt mit der eingestellten Ansicht', async () => {
    app = await renderApp({ settings: { startView: 'month' } })

    const buttons = app.$$('[role=group][aria-label="Ansicht"] button')
    expect(buttons.map((b) => b.textContent)).toEqual(['Tagesspalten', 'Woche', 'Monat'])
    expect(buttons.find((b) => b.getAttribute('aria-pressed') === 'true')?.textContent).toBe(
      'Monat',
    )
    expect(app.$('.mo')).not.toBeNull()
  })

  it('merkt sich die zuletzt geöffnete Ansicht', async () => {
    app = await renderApp()
    expect(app.settings().lastView).toBe('week')

    await view('month')

    expect(app.settings().lastView).toBe('month')
    // Die feste Startansicht bleibt, wie sie eingestellt ist
    expect(app.settings().startView).toBe('week')
  })

  it('beginnt mit der zuletzt geöffneten Ansicht, wenn das so eingestellt ist', async () => {
    app = await renderApp({ settings: { startView: 'last', lastView: 'dayColumns' } })

    expect(app.$('.board')).not.toBeNull()
    expect(
      app.$('[role=group][aria-label="Ansicht"] button[aria-pressed="true"]')?.textContent,
    ).toBe('Tagesspalten')
  })
})

describe('Tagesspalten', () => {
  it('zeigt sieben Tage mit Wochentag, Datum und Zahl der Einträge', async () => {
    app = await renderApp({
      settings: { dayMonthName: false },
      items: [
        item({ startMs: at(11, 9), endMs: at(11, 10) }),
        item({ startMs: at(11, 14), endMs: at(11, 15) }),
        item({ type: 'task', startMs: at(11, 8), endMs: at(11, 9) }),
        item({ startMs: at(12, 9), endMs: at(12, 10) }),
      ],
    })

    await view('dayColumns')

    expect(app.$$('.dcol .dhd b').map((b) => b.textContent)).toEqual([
      'Montag',
      'Dienstag',
      'Mittwoch',
      'Donnerstag',
      'Freitag',
      'Samstag',
      'Sonntag',
    ])
    expect(app.$$('.dcol .dhd .muted').map((b) => b.textContent)[0]).toBe(
      '11. Januar · 2 Termine, 1 offen',
    )
    expect(app.$$('.dcol .dhd .muted').map((b) => b.textContent)[1]).toBe(
      '12. Januar · 1 Termin, 0 offen',
    )
    expect(app.$$('.dcol.today').length).toBe(1)
  })

  it('zeigt Karten mit Zeit, bei Aufgaben mit Dauer und Kalender', async () => {
    app = await renderApp({
      items: [
        item({ id: 'e', title: 'Zahnarzt', startMs: at(12, 16), endMs: at(12, 17) }),
        item({
          id: 't',
          title: 'Rückruf',
          type: 'task',
          startMs: at(12, 11),
          endMs: at(12, 11, 15),
        }),
        allDay('messe', 12, 13),
      ],
      calendars: [calendar({ name: 'Arbeit' })],
    })

    await view('dayColumns')

    const cards = app.$$('.dcol.today .card')
    expect(cards.map((c) => c.dataset.item)).toEqual(['messe', 't', 'e'])
    expect(app.text('.card[data-item="messe"] .tm')).toBe('ganztägig')
    expect(app.text('.card[data-item="e"] .tm')).toBe('16:00–17:00')
    expect(app.text('.card[data-item="t"] .tm')).toBe('11:00 · 15 Min')
    expect(app.text('.card[data-item="t"] .cal')).toBe('Arbeit')
    expect(app.$('.card[data-item="t"] .cb')).not.toBeNull()
  })

  // Heute ist Dienstag; in einem so schmalen Fenster reicht der Platz nur für den Montag
  const todayIsShown = () => {
    const board = app.$('.board')?.getBoundingClientRect()
    const today = app.$('.dcol.today')?.getBoundingClientRect()
    if (!board || !today) throw new Error('Tagesspalten fehlen')
    return today.left >= board.left - 1 && today.right <= board.right + 1
  }

  // Im schmalen Fenster ist die Aufgabenliste zu; hier ist nur die Seite schmal, nicht das Fenster
  const NARROW = { startView: 'dayColumns', taskListShown: false } as const

  it('rollt in einem schmalen Fenster die Spalte von heute ins Bild (V201)', async () => {
    app = await renderApp({ width: 480, settings: NARROW })

    expect(todayIsShown()).toBe(true)
  })

  it('rollt auch nach «Heute» wieder dorthin; beim Blättern bleibt die Ansicht stehen', async () => {
    app = await renderApp({ width: 480, settings: NARROW })
    const board = app.$('.board') as HTMLElement

    board.scrollLeft = 0
    await app.click('.tb [aria-label="Weiter"]')
    await app.click('.tb [aria-label="Zurück"]')
    expect(board.scrollLeft).toBe(0)

    await app.click('.tb .nav-today')
    expect(todayIsShown()).toBe(true)
  })
})

describe('Monat', () => {
  it('zeigt den Monat mit den Wochentagen und allen seinen Wochen', async () => {
    app = await renderApp({ settings: { dayMonthName: false } })

    await view('month')

    expect(app.text('.tb .ttl')).toBe('Januar 2027')
    expect(app.$$('.moh span').map((s) => s.textContent)).toEqual([
      'Montag',
      'Dienstag',
      'Mittwoch',
      'Donnerstag',
      'Freitag',
      'Samstag',
      'Sonntag',
    ])
    expect(app.$$('.mow').length).toBe(5)
    expect(
      app
        .$$('.mow .mc')
        .map((c) => c.querySelector('.n')?.textContent)
        .slice(0, 5),
    ).toEqual(['28', '29', '30', '31', '1'])
    expect(app.$$('.mow .mc.o').length).toBe(4)
    expect(app.text('.mow .mc.t .n')).toBe('12')
  })

  it('zeigt Termine als Balken, mehrtägige über die Tage durchgezogen', async () => {
    app = await renderApp({
      items: [
        allDay('ski', 16, 18),
        item({ id: 'z', title: 'Zahnarzt', startMs: at(12, 16), endMs: at(12, 17) }),
      ],
    })

    await view('month')

    expect(app.$('.mow .bar[data-item="ski"]')?.style.gridColumn).toBe('6 / span 2')
    expect(app.text('.mow .bar[data-item="z"]')).toBe('16:00Zahnarzt')
  })

  it('füllt die Woche mit so vielen Zeilen, wie in ihrer Höhe Platz haben, und nennt den Rest', async () => {
    app = await renderApp({
      height: 1100,
      items: Array.from({ length: 12 }, (_, n) => allDay(`e${n}`, 13, 14)),
    })

    await view('month')
    await app.settled()

    const bars = app.$$('.mow .bar').map((bar) => bar.getBoundingClientRect().bottom)
    const more = app.$('.mow .mc[data-date="2027-01-13"] .more')
    // Mehr als die früheren vier, und unter dem letzten Balken hätte kein weiterer Platz
    expect(bars.length).toBeGreaterThan(4)
    expect(more?.textContent).toBe(`+${12 - bars.length} weitere`)
    const moreTop = more?.getBoundingClientRect().top ?? 0
    expect(Math.max(...bars)).toBeLessThanOrEqual(moreTop)
    expect(moreTop - Math.max(...bars)).toBeLessThan(24)
  })

  it('zeigt alle Einträge eines Tages, solange sie in der Zeile Platz haben', async () => {
    app = await renderApp({
      height: 1100,
      items: [1, 2, 3, 4, 5].map((n) => allDay(`e${n}`, 13, 14)),
    })

    await view('month')
    await app.settled()

    const row = app.$('.mow .mc[data-date="2027-01-13"]')?.getBoundingClientRect()
    const bars = app.$$('.mow .bar').map((bar) => bar.getBoundingClientRect().bottom)
    expect(bars.length).toBe(5)
    expect(Math.max(...bars)).toBeLessThanOrEqual(row?.bottom ?? 0)
    expect(app.$('.mow .more')).toBeNull()
  })

  it('zeigt in einem niedrigen Fenster weniger Zeilen, statt über die Woche hinauszulaufen', async () => {
    app = await renderApp({
      height: 600,
      items: [1, 2, 3, 4].map((n) => allDay(`e${n}`, 13, 14)),
    })

    await view('month')
    await app.settled()

    const row = app.$('.mow .mc[data-date="2027-01-13"]')?.getBoundingClientRect()
    const bars = app.$$('.mow .bar').map((bar) => bar.getBoundingClientRect().bottom)
    expect(bars.length).toBeLessThan(4)
    expect(Math.max(...bars)).toBeLessThanOrEqual(row?.bottom ?? 0)
    expect(app.text('.mow .mc[data-date="2027-01-13"] .more')).toBe(`+${4 - bars.length} weitere`)
  })

  it('rechnet mit der wirklichen Höhe der Woche, auch wenn sie sehr niedrig ist', async () => {
    app = await renderApp({
      height: 380,
      items: [1, 2, 3, 4].map((n) => allDay(`e${n}`, 13, 14)),
    })

    await view('month')
    await app.settled()

    const row = app.$('.mow .mc[data-date="2027-01-13"]')?.getBoundingClientRect()
    const bars = app.$$('.mow .bar').map((bar) => bar.getBoundingClientRect().bottom)
    expect(row?.height).toBeLessThan(104)
    // Einer steht immer da; ein zweiter nur, wenn er in der Zeile Platz hat
    expect(bars.length === 1 || Math.max(...bars) <= (row?.bottom ?? 0)).toBe(true)
    expect(app.text('.mow .mc[data-date="2027-01-13"] .more')).toBe(`+${4 - bars.length} weitere`)
  })

  it('zeigt auch in einem niedrigen Fenster alle sechs Wochen eines langen Monats (V97)', async () => {
    app = await renderApp({ height: 560 })
    await view('month')
    // Der Mai 2027 beginnt an einem Samstag und braucht sechs Wochen
    for (let step = 0; step < 4; step += 1) await app.click('.tb [aria-label="Weiter"]')
    await app.settled()

    expect(app.text('.tb .ttl')).toBe('Mai 2027')
    const rows = app.$$('.mow').map((row) => row.getBoundingClientRect())
    const frame = app.$('.mows')?.getBoundingClientRect()
    expect(rows.length).toBe(6)
    expect(Math.round(rows.at(-1)?.bottom ?? 0)).toBeLessThanOrEqual(Math.round(frame?.bottom ?? 0))
    expect(app.$('.mow .mc[data-date="2027-06-06"] .n')).not.toBeNull()
  })

  it('öffnet mit «weitere» die Woche dieses Tages', async () => {
    app = await renderApp({
      items: Array.from({ length: 30 }, (_, n) => allDay(`e${n}`, 20, 21)),
    })
    await view('month')
    await app.settled()

    await app.click('.mow .mc[data-date="2027-01-20"] .more')

    expect(app.text('.tb .ttl')).toBe('18. – 24. Januar 2027 · KW 3')
    expect(app.$('.wk')).not.toBeNull()
  })

  it('blättert monatsweise und liest die Einträge des neuen Monats', async () => {
    app = await renderApp({ items: [allDay('fasnacht', 32 + 7, 32 + 8)] })
    await view('month')

    await app.click('.tb [aria-label="Weiter"]')

    expect(app.text('.tb .ttl')).toBe('Februar 2027')
    expect(app.$$('.mow').length).toBe(4)
    expect(app.$('.bar[data-item="fasnacht"]')).not.toBeNull()

    await app.click('.tb .nav-today')
    expect(app.text('.tb .ttl')).toBe('Januar 2027')
  })

  it('kehrt vom Monat in die Woche von heute zurück', async () => {
    app = await renderApp()
    await view('month')

    await view('week')

    expect(app.text('.tb .ttl')).toBe('11. – 17. Januar 2027 · KW 2')
  })
})
