import { afterEach, describe, expect, it } from 'vitest'
import { calendar, item } from '../../../tests/support/items'
import { at, type RenderedApp, renderApp } from '../../../tests/support/render-app'

let app: RenderedApp
afterEach(() => app?.unmount())

const calendars = [
  calendar({ id: 'work', name: 'Arbeit', color: '#1f6feb' }),
  calendar({ id: 'home', name: 'Privat', color: '#1a7f37' }),
  calendar({ id: 'holidays', name: 'Feiertage', color: '#8250df', isReadOnly: true }),
]
const items = () => [
  item({ id: 'sitzung', calendarId: 'work', startMs: at(13, 9), endMs: at(13, 10) }),
  item({ id: 'turnen', calendarId: 'home', startMs: at(13, 18), endMs: at(13, 19) }),
  item({
    id: 'einkauf',
    calendarId: 'home',
    type: 'task',
    title: 'Einkauf',
    startMs: null,
    endMs: null,
  }),
]
const row = (id: string) => app.$(`.side .calrow[data-calendar="${id}"]`)
const box = (id: string) => row(id)?.querySelector('input') as HTMLInputElement

describe('Kalender in der Seitenleiste', () => {
  it('führt jeden Kalender mit Haken, Farbe und Namen', async () => {
    app = await renderApp({ calendars, items: items() })

    expect(app.text('.side [data-section="calendars"] h3')).toBe('Kalender')
    expect(app.$$('.side .calrow .nm').map((el: Element) => el.textContent)).toEqual([
      'Arbeit',
      'Privat',
      'Feiertage',
    ])
    expect(box('work').checked).toBe(true)
    expect((row('home') as HTMLElement).style.getPropertyValue('--c')).toBe('#1a7f37')
  })

  it('kennzeichnet den Standardkalender und schreibgeschützte Kalender', async () => {
    app = await renderApp({ calendars, items: items() })

    expect(row('work')?.querySelector('.tag')?.textContent).toBe('Standard')
    expect(row('home')?.querySelector('.tag')).toBeNull()
    expect(row('holidays')?.querySelector('.mark')?.getAttribute('title')).toBe('Schreibgeschützt')
  })

  it('blendet die Einträge eines Kalenders aus und merkt sich das', async () => {
    app = await renderApp({ calendars, items: items() })

    await app.click('.side .calrow[data-calendar="home"] input')

    expect(app.$('.blk[data-item="turnen"]')).toBeNull()
    expect(app.$('.blk[data-item="sitzung"]')).not.toBeNull()
    expect(app.$('.tasks .card[data-item="einkauf"]')).toBeNull()
    expect(app.$('.mini .md[data-date="2027-01-13"]')?.getAttribute('title')).toBe('1 Termin')
    expect(app.settings().hiddenCalendarIds).toEqual(['home'])

    await app.click('.side .calrow[data-calendar="home"] input')
    expect(app.$('.blk[data-item="turnen"]')).not.toBeNull()
    expect(app.settings().hiddenCalendarIds).toEqual([])
  })

  it('bleibt ausgeblendet, wenn das so gespeichert ist', async () => {
    app = await renderApp({ calendars, items: items(), settings: { hiddenCalendarIds: ['work'] } })

    expect(box('work').checked).toBe(false)
    expect(app.$('.blk[data-item="sitzung"]')).toBeNull()
  })

  it('lässt wählen, in welchem Kalender neue Einträge landen; geschützte stehen nicht zur Wahl', async () => {
    app = await renderApp({ calendars, items: items() })
    const select = app.$('.side .deflt select') as HTMLSelectElement

    expect(app.text('.side .deflt label')).toContain('Neue Einträge landen in')
    expect([...select.options].map((option) => option.textContent)).toEqual(['Arbeit', 'Privat'])
    expect(select.value).toBe('work')

    select.value = 'home'
    select.dispatchEvent(new Event('change', { bubbles: true }))
    await app.settled()

    expect(app.settings().defaultCalendarId).toBe('home')
    expect(row('home')?.querySelector('.tag')?.textContent).toBe('Standard')
  })

  it('warnt bei einem Kalender, der sich nicht lesen liess', async () => {
    app = await renderApp({ calendars, items: items(), settings: { sidebarShown: true } })
    app.source.getItems = async () => [
      { calendarId: 'home', items: [], durationMs: 1, error: 'offline' },
    ]

    app.source.emitCalendar({ what: 'reloaded', calendarId: 'home' })
    await app.settled()

    expect(row('home')?.querySelector('.mark.bad')?.getAttribute('title')).toBe(
      'Dieser Kalender liess sich nicht lesen.',
    )
  })
})

describe('Abhaken', () => {
  const task = () =>
    item({
      id: 'rueckruf',
      type: 'task',
      title: 'Rückruf',
      startMs: at(13, 11),
      endMs: at(13, 11, 30),
    })
  const modifies = () => app.source.callsOf('modifyItem').map((args) => args.slice(1))

  it('hakt eine Aufgabe mit dem Kästchen ab und meldet es', async () => {
    app = await renderApp({ items: [task()], settings: { completedShown: true } })

    await app.click('.blk[data-item="rueckruf"] .cb')

    expect(modifies()).toEqual([[{ isCompleted: true }, {}]])
    expect(app.$('.blk[data-item="rueckruf"]')?.classList.contains('done')).toBe(true)
    expect(app.$('.blk[data-item="rueckruf"] .cb')?.getAttribute('aria-pressed')).toBe('true')
    expect(app.text('.toast .msg')).toBe('Erledigt: Rückruf')
  })

  it('macht das Abhaken mit «Rückgängig» ungeschehen', async () => {
    app = await renderApp({ items: [task()] })
    await app.click('.blk[data-item="rueckruf"] .cb')

    await app.click('.toast [data-act="undo"]')

    expect(modifies()[1]).toEqual([{ isCompleted: false }, {}])
    expect(app.$('.blk[data-item="rueckruf"]')?.classList.contains('done')).toBe(false)
  })

  it('hakt bei einer Serie nur dieses Vorkommen ab, ohne zu fragen (V112)', async () => {
    app = await renderApp({ items: [{ ...task(), isSeries: true, recurrenceId: 'r1' }] })

    await app.click('.blk[data-item="rueckruf"] .cb')

    expect(app.$('.dlg')).toBeNull()
    expect(modifies()).toEqual([[{ isCompleted: true }, { scope: 'this' }]])

    await app.click('.toast [data-act="undo"]')
    expect(modifies()[1]).toEqual([{ isCompleted: false }, { scope: 'this' }])
  })

  it('nimmt eine abgehakte Aufgabe aus der Woche, solange Erledigtes ausgeblendet ist (K8.4)', async () => {
    app = await renderApp({ items: [task()] })

    await app.click('.blk[data-item="rueckruf"] .cb')

    expect(app.$('.blk[data-item="rueckruf"]')).toBeNull()
    expect(app.text('.toast .msg')).toBe('Erledigt: Rückruf')

    await app.click('.toast [data-act="undo"]')
    expect(app.$('.blk[data-item="rueckruf"]')).not.toBeNull()
  })

  it('öffnet eine erledigte Aufgabe wieder', async () => {
    app = await renderApp({
      items: [{ ...task(), isCompleted: true }],
      settings: { completedShown: true },
    })

    await app.click('.blk[data-item="rueckruf"] .cb')

    expect(modifies()).toEqual([[{ isCompleted: false }, {}]])
    expect(app.text('.toast .msg')).toBe('Wieder offen: Rückruf')
  })

  it('nimmt eine abgehakte ungeplante Aufgabe aus der Aufgabenliste', async () => {
    app = await renderApp({
      items: [item({ id: 'belege', type: 'task', title: 'Belege', startMs: null, endMs: null })],
    })

    await app.click('.tasks .card[data-item="belege"] .cb')

    expect(app.$('.tasks .card[data-item="belege"]')).toBeNull()
    expect(app.text('.toast .msg')).toBe('Erledigt: Belege')
  })
})
