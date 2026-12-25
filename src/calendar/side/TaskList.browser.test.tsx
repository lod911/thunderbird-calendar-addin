// K8.4: Die Aufgabenliste rechts neben Woche, Tagesspalten und Monat; Aufgaben und erledigte
// Aufgaben lassen sich in den Ansichten ausblenden.
import { afterEach, describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import { calendar, item } from '../../../tests/support/items'
import { at, type RenderedApp, renderApp } from '../../../tests/support/render-app'

let app: RenderedApp
afterEach(() => app?.unmount())

const calendars = [calendar({ id: 'work', name: 'Arbeit' })]
const task = (fields: Parameters<typeof item>[0]) => item({ type: 'task', ...fields })
const section = (name: string) => app.$(`.tasks [data-section="${name}"]`)
const titles = (name: string) =>
  [...(section(name)?.querySelectorAll('.card .bt') ?? [])].map((el) => el.textContent)
/** Steht der Eintrag in der Ansicht selbst (nicht in einer Liste daneben)? */
const isInView = (id: string) =>
  app.$$(`[data-item="${id}"]`).some((element) => !element.closest('.tasks, .side'))
const TOGGLE = '.tb [data-act="tasks"]'
const WEEK = [
  item({ id: 'sitzung', title: 'Sitzung', startMs: at(13, 9), endMs: at(13, 10) }),
  task({ id: 'offerte', title: 'Offerte prüfen', startMs: at(13, 8), endMs: at(13, 8, 30) }),
  task({
    id: 'belege',
    title: 'Belege ordnen',
    startMs: at(12, 14),
    endMs: at(12, 14, 30),
    isCompleted: true,
  }),
  task({ id: 'idee', title: 'Idee notieren', startMs: null, endMs: null }),
]

describe('Aufgabenliste rechts (K8.4)', () => {
  it('steht rechts neben der Woche und trägt den Titel «Aufgaben»', async () => {
    app = await renderApp({ calendars, items: WEEK })

    const list = app.$('.tasks') as HTMLElement
    const week = app.$('.wk') as HTMLElement
    expect(app.text('.tasks .tkh h2')).toBe('Aufgaben')
    expect(list.getBoundingClientRect().left).toBeGreaterThanOrEqual(
      week.getBoundingClientRect().right - 1,
    )
    // Links stehen nur noch Monatsleiste und Kalender
    expect(app.$('.side [data-section="unscheduled"]')).toBeNull()
    expect(app.$('.side [data-section="overdue"]')).toBeNull()
    expect(app.$('.side [data-section="calendars"]')).not.toBeNull()
  })

  it('steht auch neben Tagesspalten und Monat', async () => {
    app = await renderApp({ calendars, items: WEEK })

    await app.click('.tb [data-view="dayColumns"]')
    expect(app.$('.board')).not.toBeNull()
    expect(titles('unscheduled')).toEqual(['Idee notieren'])

    await app.click('.tb [data-view="month"]')
    await app.settled()
    expect(titles('unscheduled')).toEqual(['Idee notieren'])
    expect(titles('planned')).toEqual(['Offerte prüfen'])
  })

  it('führt die Aufgaben des gezeigten Zeitraums mit ihrem Tag', async () => {
    app = await renderApp({ calendars, items: WEEK })

    const planned = section('planned')
    expect(planned?.querySelector('h3')?.textContent).toBe('Im gezeigten Zeitraum')
    expect(planned?.querySelector('.cnt')?.textContent).toBe('1')
    expect(titles('planned')).toEqual(['Offerte prüfen'])
    expect(planned?.querySelector('.card .tm')?.textContent).toBe('Mi. 13. Januar, 08:00 · 30 Min')
  })

  it('sagt, wenn im Zeitraum keine Aufgabe liegt', async () => {
    app = await renderApp({ calendars })

    expect(app.text('.tasks [data-section="planned"] .empty')).toBe(
      'Keine Aufgabe in diesem Zeitraum.',
    )
  })

  it('führt ungeplante Aufgaben mit ihrer Zahl, erledigte nicht', async () => {
    app = await renderApp({
      calendars,
      items: [
        task({ id: 'a', title: 'Angebot prüfen', startMs: null, endMs: null }),
        task({ id: 'b', title: 'Belege ordnen', startMs: null, endMs: null }),
        task({ id: 'c', title: 'Erledigt', startMs: null, endMs: null, isCompleted: true }),
      ],
    })

    const open = section('unscheduled')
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

    expect(app.text('.tasks [data-section="unscheduled"] .empty')).toBe(
      'Alles eingeplant. Zieh eine Aufgabe hierher, um sie wieder ungeplant zu machen.',
    )
    expect(section('overdue')).toBeNull()
  })

  it('führt überfällige Aufgaben eigens und nennt ihren Tag in Rot', async () => {
    app = await renderApp({
      calendars,
      items: [
        task({ id: 'alt', title: 'Mahnung', startMs: at(11, 11), endMs: at(11, 11, 15) }),
        // Heute, die Uhrzeit ist vorbei: überfällig wie im Bereich Heute
        task({ id: 'frueh', title: 'Heute früh', startMs: at(12, 8), endMs: at(12, 9) }),
        task({ id: 'heute', title: 'Heute fällig', startMs: at(12, 14), endMs: at(12, 15) }),
      ],
    })

    const overdue = section('overdue')
    expect(overdue?.querySelector('h3.late')?.textContent).toBe('Überfällig')
    expect(overdue?.querySelector('.cnt')?.textContent).toBe('2')
    expect(titles('overdue')).toEqual(['Mahnung', 'Heute früh'])
    expect(overdue?.querySelector('.card .bt')?.textContent).toBe('Mahnung')
    expect(overdue?.querySelector('.card .tm.late')?.textContent).toBe(
      'Mo. 11. Januar, 11:00 · 15 Min',
    )
    // Überfälliges steht nur einmal in der Liste
    expect(titles('planned')).toEqual(['Heute fällig'])
  })
})

describe('Aufgabenliste ein- und ausblenden (K8.4)', () => {
  it('lässt sich mit dem Knopf rechts in der Kopfzeile aus- und einblenden und merkt sich das', async () => {
    app = await renderApp({ calendars, items: WEEK })
    expect(app.$(TOGGLE)?.getAttribute('aria-label')).toBe('Aufgabenliste ein- oder ausblenden')
    expect(app.$(TOGGLE)?.getAttribute('aria-pressed')).toBe('true')

    await app.click(TOGGLE)

    expect(app.$('.tasks')).toBeNull()
    expect(app.settings().taskListShown).toBe(false)
    expect(app.$(TOGGLE)?.getAttribute('aria-pressed')).toBe('false')

    await app.click(TOGGLE)
    expect(app.$('.tasks')).not.toBeNull()
    expect(app.settings().taskListShown).toBe(true)
  })

  it('schliesst mit dem Kreuz in ihrem Kopf', async () => {
    app = await renderApp({ calendars })

    await app.click('.tasks [data-act="tasks-close"]')

    expect(app.$('.tasks')).toBeNull()
    expect(app.settings().taskListShown).toBe(false)
  })

  it('bleibt ausgeblendet, wenn das so gespeichert ist', async () => {
    app = await renderApp({ calendars, settings: { taskListShown: false } })

    expect(app.$('.tasks')).toBeNull()
    expect(app.$('.wk')).not.toBeNull()
  })

  it('zeigt den Knopf nur im Bereich Planen', async () => {
    app = await renderApp({ calendars })

    await app.click('.tb [data-area="today"]')

    expect(app.$(TOGGLE)).toBeNull()
    expect(app.$('.tasks')).toBeNull()
  })

  it('zeigt sie mit dem Befehl «Aufgaben», auch wenn sie ausgeblendet war', async () => {
    app = await renderApp({ calendars, settings: { taskListShown: false } })

    await app.command({ kind: 'tasks' })

    expect(app.$('.tasks')).not.toBeNull()
  })
})

describe('Aufgabenliste im schmalen Fenster (K8.4)', () => {
  /** Stellt auch das Fenster des Browsers so breit, damit die Regeln für schmale Fenster greifen */
  async function narrow(width: number, run: () => Promise<void>) {
    const before = { width: window.innerWidth, height: window.innerHeight }
    await page.viewport(width, 800)
    try {
      app = await renderApp({ calendars, items: WEEK, width })
      await run()
    } finally {
      await page.viewport(before.width, before.height)
    }
  }

  it('bleibt zu, bis der Knopf sie über die Ansicht legt; gespeichert wird das nicht', async () => {
    await narrow(1000, async () => {
      expect(app.$('.tasks')).toBeNull()
      expect(app.$(TOGGLE)?.getAttribute('aria-pressed')).toBe('false')

      await app.click(TOGGLE)

      const list = app.$('.tasks') as HTMLElement
      expect(getComputedStyle(list).position).toBe('absolute')
      expect(Math.round(list.getBoundingClientRect().right)).toBe(1000)
      expect(app.settings().taskListShown).toBe(true)

      await app.click('.tasks [data-act="tasks-close"]')
      expect(app.$('.tasks')).toBeNull()
      expect(app.settings().taskListShown).toBe(true)
    })
  })
})

describe('Aufgaben in den Ansichten (K8.4)', () => {
  it('blendet erledigte Aufgaben in der Woche aus, solange nichts anderes eingestellt ist', async () => {
    app = await renderApp({ calendars, items: WEEK })

    expect(isInView('sitzung')).toBe(true)
    expect(isInView('offerte')).toBe(true)
    expect(isInView('belege')).toBe(false)
    expect(titles('planned')).toEqual(['Offerte prüfen'])
  })

  it('zeigt erledigte Aufgaben in Ansicht und Liste, wenn es so eingestellt ist', async () => {
    app = await renderApp({ calendars, items: WEEK, settings: { completedShown: true } })

    expect(isInView('belege')).toBe(true)
    expect(titles('planned')).toEqual(['Offerte prüfen', 'Belege ordnen'])
  })

  it('zeigt in den Ansichten nur Termine, wenn Aufgaben dort ausgeblendet sind', async () => {
    app = await renderApp({ calendars, items: WEEK, settings: { tasksInViews: false } })

    expect(isInView('sitzung')).toBe(true)
    expect(isInView('offerte')).toBe(false)
    // In der Liste bleiben sie
    expect(titles('planned')).toEqual(['Offerte prüfen'])

    await app.click('.tb [data-view="month"]')
    await app.settled()
    expect(isInView('sitzung')).toBe(true)
    expect(isInView('offerte')).toBe(false)
  })

  it('schaltet beides mit den Kästchen unten in der Liste um', async () => {
    app = await renderApp({ calendars, items: WEEK })
    const inViews = '.tasks .tko [data-k="tasksInViews"]'
    const completed = '.tasks .tko [data-k="completedShown"]'
    expect(app.$<HTMLInputElement>(inViews)?.checked).toBe(true)
    expect(app.$<HTMLInputElement>(completed)?.checked).toBe(false)
    expect(app.$$('.tasks .tko label').map((label) => label.textContent)).toEqual([
      'Aufgaben im Kalender zeigen',
      'Erledigte zeigen',
    ])

    await app.click(completed)
    expect(app.settings().completedShown).toBe(true)
    expect(isInView('belege')).toBe(true)

    await app.click(inViews)
    expect(app.settings().tasksInViews).toBe(false)
    expect(isInView('offerte')).toBe(false)
    expect(isInView('belege')).toBe(false)
  })
})
