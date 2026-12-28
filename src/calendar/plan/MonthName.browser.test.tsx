// «Kalendertag mit Monatsname anzeigen» in Planen, Zeit finden und Heute (K15.3).
import { afterEach, describe, expect, it } from 'vitest'
import { item } from '../../../tests/support/items'
import { type AppOptions, at, type RenderedApp, renderApp } from '../../../tests/support/render-app'
import type { Settings } from '../../core/settings/settings'

let app: RenderedApp
afterEach(() => app?.unmount())

const DAY = '[data-date="2027-01-13"]'
const start = async (settings: Partial<Settings>, options: AppOptions = {}) => {
  app = await renderApp({
    width: 1900,
    ...options,
    settings: { taskListShown: false, ...settings },
  })
}
/** Was zu lesen ist, ohne die ausgeblendete andere Länge; je Zeile ein Eintrag */
const readLines = (element: HTMLElement | null | undefined) =>
  // biome-ignore lint/performance/useDomNodeTextContent: textContent enthielte auch das Ausgeblendete
  (element?.innerText ?? '').split('\n').map((line) => line.trim())
const lines = (selector: string) => readLines(app.$<HTMLElement>(selector))
/** Ob alles Sichtbare im Kopf in ihm Platz hat */
const overflowing = (selector: string) =>
  app.$$(selector).filter((head) => {
    const edge = head.getBoundingClientRect().right + 0.5
    return [...head.querySelectorAll('*')].some((el) => el.getBoundingClientRect().right > edge)
  }).length

describe('Kalendertag mit Monatsname (K15.3)', () => {
  it.each([
    ['Planen: Woche', { startView: 'week' }, '.wkh .dh'],
    ['Zeit finden: Woche', { startArea: 'findTime', findTimeView: 'week' }, '.wkh .dh'],
  ] as const)('%s: Wochentag, darunter das ganze Datum', async (_name, settings, head) => {
    await start(settings)
    expect(lines(head + DAY)).toEqual(['Mittwoch', '13. Januar 2027'])
    expect(overflowing(head)).toBe(0)
  })

  it('Zeit finden: Tag zeigt den Wochentag, darunter das ganze Datum', async () => {
    await start({ startArea: 'findTime', findTimeView: 'day' })
    expect(lines('.wkh .dh')).toEqual(['Dienstag', '12. Januar 2027'])
  })

  it.each([
    ['Planen', { startView: 'month' }],
    ['Zeit finden', { startArea: 'findTime', findTimeView: 'month' }],
  ] as const)('%s: Monat nennt in jeder Zelle das ganze Datum', async (_name, settings) => {
    await start(settings)
    expect(lines(`.mc${DAY} .n`)).toEqual(['13. Januar 2027'])
    expect(overflowing('.mc')).toBe(0)
  })

  it('Tagesspalten: das Datum neben dem Wochentag, darunter die Anzahl', async () => {
    await start(
      { startView: 'dayColumns' },
      { items: [item({ startMs: at(13, 9), endMs: at(13, 10) })] },
    )
    const head = app.$$('.dcol .dhd').find((el) => el.dataset.date === '2027-01-13')
    expect(readLines(head)).toEqual(['Mittwoch, 13. Januar 2027', '1 Termin, 0 offen'])
  })

  it('Heute: unter «Aufgaben heute» und «Termine heute» steht der Tag', async () => {
    await start(
      { startArea: 'today' },
      {
        items: [
          item({ startMs: at(12, 14), endMs: at(12, 15) }),
          item({ type: 'task', startMs: at(12, 16), endMs: at(12, 17) }),
          item({ type: 'task', startMs: at(8, 9), endMs: at(8, 10) }),
        ],
      },
    )
    const groups = app.$$('.hl section').map((group) => ({
      title: group.querySelector('h3')?.textContent,
      day: group.querySelector('.hday')?.textContent,
    }))
    expect(groups).toEqual([
      { title: 'Überfällig · 1', day: undefined },
      { title: 'Aufgaben heute · 1', day: 'Dienstag, 12. Januar 2027' },
      { title: 'Termine heute · 1', day: 'Dienstag, 12. Januar 2027' },
    ])
  })

  it('kürzt in schmalen Spalten, statt abzuschneiden', async () => {
    await start({ startView: 'week' }, { width: 1000 })
    expect(lines(`.wkh .dh${DAY}`)).toEqual(['Mi', '13. Jan.'])
    expect(overflowing('.wkh .dh')).toBe(0)
    app.unmount()

    await start({ startView: 'month' }, { width: 1000 })
    expect(lines(`.mc${DAY} .n`)).toEqual(['13. Jan.'])
    expect(overflowing('.mc')).toBe(0)
  })

  it('zeigt lange Monatsnamen nie abgeschnitten', async () => {
    for (const width of [1000, 1200, 1400, 1600]) {
      for (const [startView, head] of [
        ['week', '.wkh .dh'],
        ['month', '.mc'],
      ] as const) {
        await start({ startView }, { width })
        for (let month = 1; month < 9; month += 1) await app.click('.mini .mh .ib:last-child')
        expect(lines(head).at(-1)).toMatch(/Sept|Aug/)
        // Der heutige Tag ist hervorgehoben und braucht mehr Platz
        for (const day of app.$$(head)) day.classList.add('today', 't')
        expect(overflowing(head), `${startView} bei ${width}`).toBe(0)
        app.unmount()
      }
    }
  })

  it('zeigt ohne die Einstellung überall nur die Zahl wie bisher', async () => {
    await start({ startView: 'month', dayMonthName: false })
    expect(lines(`.mc${DAY} .n`)).toEqual(['13'])
    app.unmount()

    await start({ startView: 'dayColumns', dayMonthName: false })
    expect(app.$$('.dcol .dhd .muted')[2]?.textContent).toBe('13. Januar · 0 Termine, 0 offen')
    app.unmount()

    await start(
      { startArea: 'today', dayMonthName: false },
      { items: [item({ startMs: at(12, 14), endMs: at(12, 15) })] },
    )
    expect(app.$('.hl h3')?.textContent).toBe('Termine heute · 1')
    expect(app.$('.hl .hday')).toBeNull()
  })
})
