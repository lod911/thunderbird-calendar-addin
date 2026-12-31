import { afterEach, describe, expect, it } from 'vitest'
import { calendar, item } from '../../../tests/support/items'
import { alphabetical } from '../../../tests/support/order'
import { moveTo, type Point, press as pointerDown, release } from '../../../tests/support/pointer'
import { type AppOptions, at, type RenderedApp, renderApp } from '../../../tests/support/render-app'
import { rule } from '../../core/calendar/repeat-rule'
import type { Item } from '../../core/calendar/types'
import { startView, type TaskView } from '../../core/tasks/task-view'

let app: RenderedApp
afterEach(() => app?.unmount())

const task = (title: string, fields: Partial<Item> = {}): Item =>
  item({ type: 'task', title, startMs: null, endMs: null, ...fields })
const due = (day: number, hour: number | null = null): Partial<Item> =>
  hour === null
    ? { startMs: at(day), endMs: at(day), isAllDay: true }
    : { startMs: at(day, hour), endMs: at(day, hour) }

/** Heute ist Dienstag, der 12. Januar 2027 */
const tasks = (): Item[] => [
  task('Offerte Beispiel AG senden', { id: 'offerte', ...due(12, 17) }),
  task('Belege sortieren', { id: 'belege', ...due(11) }),
  task('Muster bestellen', {
    id: 'muster',
    calendarId: 'home',
    ...due(14),
    percentComplete: 40,
    mail: { messageId: 'muster@example.com', excerpt: null },
  }),
  task('Bericht lesen', { id: 'bericht' }),
  task('Rückruf Muster', {
    id: 'rueckruf',
    ...due(10),
    isCompleted: true,
    completedMs: at(11, 10),
  }),
  ...[8, 15, 22].map((day) =>
    task('Wochenbericht', {
      id: 'serie',
      ...due(day),
      recurrenceId: `2027-01-${String(day).padStart(2, '0')}`,
      isSeries: true,
      repeat: 'weekly',
      repeatRule: rule(),
      isCompleted: day === 8,
      completedMs: day === 8 ? at(8, 16) : null,
    }),
  ),
]
const calendars = () => [calendar(), calendar({ id: 'home', name: 'Privat', color: '#bf3989' })]

const open = async (options: AppOptions = {}) => {
  app = await renderApp({ items: tasks(), calendars: calendars(), tasksTab: {}, ...options })
  return app
}
const withView = (changes: Partial<TaskView>): AppOptions => ({
  tasksTab: { view: { ...startView(), ...changes } },
})
/** Ohne Gruppen: alle Aufgaben, wie sie kommen */
const flat = (changes: Partial<TaskView> = {}): AppOptions =>
  withView({ group: [], sort: [], side: { ...startView().side, view: 'all' }, ...changes })

const titles = () => app.$$('.ttable tr.trow td[data-col="title"]').map((cell) => cell.textContent)
const groups = () => app.$$('.ttable tr.tgrp .k').map((cell) => cell.textContent)
const row = (id: string) => app.$<HTMLElement>(`.ttable tr.trow[data-id="${id}"]`)
const cell = (id: string, column: string) =>
  row(id)?.querySelector<HTMLElement>(`td[data-col="${column}"]`)?.textContent ?? null
async function type(selector: string, text: string): Promise<void> {
  const input = app.$<HTMLInputElement>(selector)
  if (!input) throw new Error(`Nicht gefunden: ${selector}`)
  input.value = text
  input.dispatchEvent(new InputEvent('input', { bubbles: true }))
  await app.settled()
}
async function press(key: string, target: Element | null = document.activeElement): Promise<void> {
  target?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  await app.settled()
}
const menu = () => app.$$('.tmenu [role^="menuitem"]').map((line) => line.textContent)

describe('Tab «Linus-Aufgaben»: Gerüst', () => {
  it('zeigt Kopfzeile, Seitenleiste, Tabelle und Fusszeile', async () => {
    await open()

    expect(app.$('main')?.dataset.area).toBe('tasks')
    expect(app.text('.tb .ttl')).toBe('Linus-Aufgaben')
    expect(app.text('.tb .vw')).toBe('Offen')
    expect(app.text('.tb [data-act="new-task"]')).toBe('Neue Aufgabe')
    expect(app.$('.tsearch')?.getAttribute('aria-label')).toBe('Suchen')
    expect(app.$$('.tside h2').map((head) => head.textContent)).toEqual([
      'Ansichten',
      'Kalender',
      'Fällig im Zeitraum',
      'Merkmale',
    ])
    expect(app.$$('.ttable thead tr:first-child th[data-col]').map((th) => th.dataset.col)).toEqual(
      ['title', 'due', 'calendar', 'status', 'percent', 'repeat', 'waiting', 'modified'],
    )
    expect(app.text('.tfoot .cnt')).toBe('5 Aufgaben')
    expect(app.text('.tfoot .bad')).toBe('1 überfällig')
  })

  it('zeigt am Start die offenen Aufgaben, nach Fälligkeit gruppiert und sortiert', async () => {
    await open()

    expect(groups()).toEqual([
      'Fällig: Überfällig',
      'Fällig: Heute',
      'Fällig: Diese Woche',
      'Fällig: Ohne Fälligkeit',
    ])
    expect(titles()).toEqual([
      'Belege sortieren',
      'Offerte Beispiel AG senden',
      'Muster bestellen',
      'Wochenbericht',
      'Bericht lesen',
    ])
    expect(app.$('.ttable tr.tgrp.bad .k')?.textContent).toBe('Fällig: Überfällig')
  })

  it('zeigt die Werte der Aufgabe in den Spalten', async () => {
    await open()

    expect(cell('muster', 'due')).toBe('Do. 14.01.2027')
    expect(cell('offerte', 'due')).toBe('Di. 12.01.2027, 17:00')
    expect(cell('muster', 'calendar')).toBe('Privat')
    expect(cell('muster', 'status')).toBe('Angefangen')
    expect(cell('muster', 'percent')).toBe('40 %')
    expect(cell('serie', 'repeat')).toBe('Wöchentlich')
    expect(row('belege')?.querySelector('td[data-col="due"]')?.classList.contains('late')).toBe(
      true,
    )
  })

  it('zeigt eine Serie als eine Zeile mit ihrer nächsten Fälligkeit', async () => {
    await open(flat())

    expect(titles().filter((title) => title === 'Wochenbericht')).toHaveLength(1)
    expect(cell('serie', 'due')).toBe('Fr. 15.01.2027')
    expect(row('serie')?.querySelector('.rep')?.getAttribute('title')).toBe(
      'Serie: gezeigt wird die nächste Fälligkeit',
    )
  })

  it('sagt, wenn nichts passt', async () => {
    await open({ items: [] })

    expect(titles()).toEqual([])
    expect(app.text('.tempty')).toBe('Keine Aufgabe passt zu Ansicht, Suche und Filtern.')
    expect(app.text('.tfoot .cnt')).toBe('0 Aufgaben')
  })

  it('behält Spaltenköpfe und Filterzeile, auch wenn ein Filter nichts mehr findet', async () => {
    await open()

    app.$('.tfl input[data-filter="title"]')?.focus()
    await type('.tfl input[data-filter="title"]', 'gibtesnicht')

    expect(titles()).toEqual([])
    expect(app.$('.tempty')).not.toBeNull()
    expect(document.activeElement).toBe(app.$('.tfl input[data-filter="title"]'))

    await type('.tfl input[data-filter="title"]', 'beleg')

    expect(titles()).toEqual(['Belege sortieren'])
    expect(app.$('.tempty')).toBeNull()
  })

  it('klappt die Seitenleiste ein und aus', async () => {
    await open()

    await app.click('.tb [data-act="side"]')
    expect(app.$('.tside')).toBeNull()
    expect(app.taskView().sideOpen).toBe(false)

    await app.click('.tb [data-act="side"]')
    expect(app.$('.tside')).not.toBeNull()
  })
})

describe('Tab «Linus-Aufgaben»: Seitenleiste', () => {
  it('zählt je Ansicht und wechselt sie mit einem Klick', async () => {
    await open()

    const counts = Object.fromEntries(
      app
        .$$('.tside .tview')
        .map((view) => [view.dataset.view, view.querySelector('.n')?.textContent]),
    )
    expect(counts).toEqual({
      all: '6',
      open: '5',
      today: '1',
      week: '3',
      late: '1',
      nodate: '1',
      wait: '0',
      done: '1',
    })
    expect(app.$('.tside .tview[data-view="late"] .n')?.classList.contains('bad')).toBe(true)

    await app.click('.tside .tview[data-view="done"]')

    expect(titles()).toEqual(['Rückruf Muster'])
    expect(app.text('.tb .vw')).toBe('Erledigt')
    expect(app.$('.tside .tview[data-view="done"]')?.getAttribute('aria-pressed')).toBe('true')
    expect(app.taskView().side.view).toBe('done')
  })

  it('filtert nach Kalender', async () => {
    await open()

    expect(app.$$('.tside .tchk[data-calendar]').map((line) => line.textContent)).toEqual([
      'Arbeit',
      'Privat',
    ])
    await app.click('.tside .tchk[data-calendar="work"] input')

    expect(titles()).toEqual(['Muster bestellen'])
    expect(app.text('.tbar.flt .txt')).toBe('Gefiltert: 1 von 5 Zeilen · Kalender: Privat')
    expect(app.taskView().side.hiddenCalendarIds).toEqual(['work'])
  })

  it('filtert nach Merkmalen', async () => {
    await open()

    await app.click('.tside .tchk[data-flag="repeat"] input')
    expect(titles()).toEqual(['Wochenbericht'])

    await app.click('.tside .tchk[data-flag="mail"] input')
    expect(titles()).toEqual([])
    expect(app.text('.tbar.flt .txt')).toBe(
      'Gefiltert: 0 von 5 Zeilen · Merkmale: aus einer Mail, wiederholt sich',
    )
  })

  it('setzt mit «Filter zurücksetzen» alles ausser der Ansicht zurück', async () => {
    await open()
    await app.click('.tside .tview[data-view="all"]')
    await app.click('.tside .tchk[data-flag="repeat"] input')
    await type('.tsearch', 'woche')

    await app.click('.tbar.flt [data-act="clear-filters"]')

    expect(app.$('.tbar.flt')).toBeNull()
    expect(titles()).toHaveLength(6)
    expect(app.$<HTMLInputElement>('.tsearch')?.value).toBe('')
    expect(app.text('.tb .vw')).toBe('Alle Aufgaben')
  })
})

describe('Tab «Linus-Aufgaben»: Fällig im Zeitraum', () => {
  const days = (mark: string) => app.$$(`.trp .hc.${mark}`).map((day) => day.dataset.date)
  const say = () => app.text('.trp .pkf .say')

  it('zeigt statt Datumsfeldern zwei Knöpfe, die das Overlay mit mehreren Monaten öffnen', async () => {
    await open()

    expect(app.$('.tside input[type="date"]')).toBeNull()
    expect(app.text('.trng .day[data-range="from"]')).toBe('beliebig')
    expect(app.text('.trng .day[data-range="to"]')).toBe('beliebig')

    await app.click('.trng .day[data-range="from"]')

    expect(app.$('.pick.trp')?.getAttribute('role')).toBe('dialog')
    expect(app.$('.pick.trp')?.getAttribute('aria-label')).toBe('Fällig im Zeitraum')
    expect(app.$$('.trp .hmo h4').map((head) => head.textContent)).toEqual([
      'Januar 2027',
      'Februar 2027',
      'März 2027',
    ])
    expect(app.$('.trp .hc.t')?.dataset.date).toBe('2027-01-12')
    expect(say()).toBe('Ersten Tag wählen')
  })

  it('setzt mit dem ersten Klick den Anfang, mit dem zweiten das Ende und schliesst', async () => {
    await open()
    await app.click('.trng .day[data-range="to"]')

    await app.click('.trp .hc[data-date="2027-01-13"]')

    expect(days('single')).toEqual(['2027-01-13'])
    expect(say()).toBe('Letzten Tag wählen (Esc: nur ab 13.01.2027)')
    expect(app.$('.pick.trp')).not.toBeNull()

    await app.click('.trp .hc[data-date="2027-02-02"]')

    expect(app.$('.pick.trp')).toBeNull()
    expect(app.text('.trng .day[data-range="from"]')).toBe('13.01.2027')
    expect(app.text('.trng .day[data-range="to"]')).toBe('02.02.2027')
    expect(titles()).toEqual(['Muster bestellen', 'Wochenbericht'])
    expect(app.text('.tbar.flt .txt')).toBe(
      'Gefiltert: 2 von 5 Zeilen · Fällig ab 13.01.2027 bis 02.02.2027',
    )
    expect(app.taskView().side).toMatchObject({ from: '2027-01-13', to: '2027-02-02' })
  })

  it('färbt den Zeitraum unter dem Zeiger als Vorschau ein', async () => {
    await open()
    await app.click('.trng .day[data-range="from"]')
    await app.click('.trp .hc[data-date="2027-01-13"]')

    app
      .$('.trp .hc[data-date="2027-01-16"]')
      ?.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }))
    await app.settled()

    expect(days('start')).toEqual(['2027-01-13'])
    expect(days('in')).toEqual(['2027-01-14', '2027-01-15'])
    expect(days('end')).toEqual(['2027-01-16'])
  })

  it('beginnt neu, wenn der zweite Klick vor dem Anfang liegt', async () => {
    await open()
    await app.click('.trng .day[data-range="from"]')
    await app.click('.trp .hc[data-date="2027-01-20"]')

    await app.click('.trp .hc[data-date="2027-01-14"]')

    expect(app.$('.pick.trp')).not.toBeNull()
    expect(days('single')).toEqual(['2027-01-14'])
  })

  it('zeigt den gewählten Zeitraum beim erneuten Öffnen und beginnt mit dem nächsten Klick neu', async () => {
    await open(withView({ side: { ...startView().side, from: '2027-01-13', to: '2027-01-15' } }))

    await app.click('.trng .day[data-range="from"]')

    expect(days('start')).toEqual(['2027-01-13'])
    expect(days('in')).toEqual(['2027-01-14'])
    expect(days('end')).toEqual(['2027-01-15'])
    expect(say()).toBe('13.01.2027 bis 15.01.2027')

    await app.click('.trp .hc[data-date="2027-01-21"]')

    expect(days('single')).toEqual(['2027-01-21'])
    expect(app.$('.pick.trp')).not.toBeNull()
  })

  it('gilt nach nur einem Klick und Esc als «ab …»', async () => {
    await open()
    await app.click('.trng .day[data-range="from"]')
    await app.click('.trp .hc[data-date="2027-01-13"]')

    await press('Escape', app.$('.pick.trp'))

    expect(app.$('.pick.trp')).toBeNull()
    expect(app.text('.trng .day[data-range="from"]')).toBe('13.01.2027')
    expect(app.text('.trng .day[data-range="to"]')).toBe('beliebig')
    expect(titles()).toEqual(['Muster bestellen', 'Wochenbericht'])
  })

  it('leert den Zeitraum mit «Zurücksetzen» und bleibt offen', async () => {
    await open(withView({ side: { ...startView().side, from: '2027-01-13', to: '2027-01-15' } }))
    await app.click('.trng .day[data-range="from"]')

    await app.click('.trp [data-pick="reset"]')

    expect(app.$('.pick.trp')).not.toBeNull()
    expect(app.$$('.trp .hc:is(.start, .in, .end, .single)')).toEqual([])
    expect(app.taskView().side).toMatchObject({ from: '', to: '' })
    expect(titles()).toHaveLength(5)
  })

  it('blättert mit den Pfeilen und springt zu heute', async () => {
    await open()
    await app.click('.trng .day[data-range="from"]')
    const first = () => app.text('.trp .hmo h4')

    await app.click('.trp [data-nav="forward"]')
    expect(first()).toBe('Februar 2027')
    await app.click('.trp [data-nav="back"]')
    await app.click('.trp [data-nav="back"]')
    expect(first()).toBe('Dezember 2026')
    await app.click('.trp .nav-today')
    expect(first()).toBe('Januar 2027')
  })

  it('zeigt im Overlay, an welchen Tagen offene Aufgaben fällig sind', async () => {
    await open()
    await app.click('.trng .day[data-range="from"]')

    expect(app.text('.trp .hc[data-date="2027-01-12"] span')).toBe('1')
    expect(app.$('.trp .hc[data-date="2027-01-12"]')?.getAttribute('title')).toBe(
      '1 Aufgabe fällig',
    )
    expect(app.text('.trp .hc[data-date="2027-01-13"] span')).toBe('')
  })

  it('leert Anfang oder Ende einzeln', async () => {
    await open(withView({ side: { ...startView().side, from: '2027-01-13', to: '2027-01-15' } }))

    await app.click('.trng [data-clear="from"]')

    expect(app.text('.trng .day[data-range="from"]')).toBe('beliebig')
    expect(app.taskView().side).toMatchObject({ from: '', to: '2027-01-15' })
    expect(app.$('.trng [data-clear="from"]')).toBeNull()
  })
})

describe('Tab «Linus-Aufgaben»: Suchen, Filtern, Sortieren, Gruppieren', () => {
  it('sucht unscharf über die sichtbaren Spalten und hebt die Treffer hervor', async () => {
    await open(flat())

    await type('.tsearch', 'mustr')

    expect(titles()).toEqual(['Muster bestellen', 'Rückruf Muster'])
    expect(row('muster')?.querySelector('td[data-col="title"] mark')?.textContent).toBe('Must')
    expect(app.text('.tbar.flt .txt')).toBe('Gefiltert: 2 von 6 Zeilen · Suche «mustr»')
    expect(app.taskView().search).toBe('mustr')
  })

  it('filtert je Spalte in der Filterzeile', async () => {
    await open(flat())

    await type('.tfl input[data-filter="calendar"]', 'priv')

    expect(titles()).toEqual(['Muster bestellen'])
    expect(app.$('.tfl input[data-filter="calendar"]')?.getAttribute('aria-label')).toBe(
      'Filter Kalender',
    )
    expect(app.text('.tbar.flt .txt')).toBe('Gefiltert: 1 von 6 Zeilen · Kalender «priv»')
  })

  describe('«x» im Suchfeld einer Spalte (K12.6)', () => {
    const filterOf = (id: string) => app.$<HTMLInputElement>(`.tfl input[data-filter="${id}"]`)
    const clears = () => app.$$('.tfl [data-clear]').map((button) => button.dataset.clear)

    it('zeigt das «x» nur in einem Feld, in dem etwas steht, und nennt die Spalte', async () => {
      await open(flat())
      expect(clears()).toEqual([])

      await type('.tfl input[data-filter="calendar"]', 'priv')

      expect(clears()).toEqual(['calendar'])
      const clear = app.$<HTMLElement>('.tfl [data-clear="calendar"]')
      expect(clear?.getAttribute('aria-label')).toBe('Suche in Kalender löschen')
      expect(clear?.tagName).toBe('BUTTON')
      // Das «x» liegt im Feld, an dessen rechtem Rand
      const field = filterOf('calendar')?.getBoundingClientRect()
      const box = clear?.getBoundingClientRect()
      expect(box?.right).toBeLessThanOrEqual(field?.right ?? 0)
      expect(box?.left).toBeGreaterThan((field?.left ?? 0) + (field?.width ?? 0) / 2)
    })

    it('löscht mit einem Klick nur dieses Feld; der Fokus bleibt im Feld', async () => {
      await open(flat())
      await type('.tfl input[data-filter="title"]', 'muster')
      await type('.tfl input[data-filter="calendar"]', 'priv')
      expect(titles()).toEqual(['Muster bestellen'])
      filterOf('calendar')?.focus()

      await app.click('.tfl [data-clear="calendar"]')

      expect(filterOf('calendar')?.value).toBe('')
      expect(titles()).toEqual(['Muster bestellen', 'Rückruf Muster'])
      expect(app.taskView().filter).toEqual({ title: 'muster' })
      expect(clears()).toEqual(['title'])
      expect(document.activeElement).toBe(filterOf('calendar'))
    })

    it('nimmt dem Feld schon beim Drücken der Maus den Fokus nicht', async () => {
      await open(flat())
      await type('.tfl input[data-filter="title"]', 'muster')
      const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true })

      app.$('.tfl [data-clear="title"]')?.dispatchEvent(down)

      expect(down.defaultPrevented).toBe(true)
    })

    it('holt den Fokus ins Feld, wenn er beim Klick woanders war', async () => {
      await open(flat())
      await type('.tfl input[data-filter="title"]', 'muster')
      app.$<HTMLElement>('.tsearch')?.focus()

      await app.click('.tfl [data-clear="title"]')

      expect(document.activeElement).toBe(filterOf('title'))
      expect(titles()).toHaveLength(6)
    })
  })

  it('sortiert mit einem Klick auf den Spaltenkopf: auf, ab, aus', async () => {
    await open(flat())
    const head = () => app.$<HTMLElement>('th[data-col="title"]')

    await app.click('th[data-col="title"] .st')
    expect(titles()[0]).toBe('Belege sortieren')
    expect(head()?.getAttribute('aria-sort')).toBe('ascending')

    await app.click('th[data-col="title"] .st')
    expect(titles()[0]).toBe('Wochenbericht')
    expect(head()?.getAttribute('aria-sort')).toBe('descending')

    await app.click('th[data-col="title"] .st')
    expect(head()?.getAttribute('aria-sort')).toBeNull()
    expect(app.taskView().sort).toEqual([])
  })

  it('nimmt mit Umschalt eine weitere Spalte zur Sortierung', async () => {
    await open(flat())

    await app.click('th[data-col="calendar"] .st')
    app
      .$('th[data-col="title"] .st')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }))
    await app.settled()

    expect(app.taskView().sort).toEqual([
      { id: 'calendar', desc: false },
      { id: 'title', desc: false },
    ])
    expect(app.text('th[data-col="title"] .ar')).toBe('▲2')
    expect(titles().at(-1)).toBe('Muster bestellen')
  })

  it('gruppiert über das Spaltenmenü und zeigt die Gruppierung als Marke', async () => {
    await open(flat())

    await app.click('th[data-col="calendar"] .cm')
    expect(menu()).toEqual([
      'Aufsteigend sortieren',
      'Absteigend sortieren',
      'Gruppieren nach Kalender',
      'Spalte ausblenden',
      'Standardbreite',
      'Spalten Anzeige anpassen …',
    ])
    await app.click('.tmenu [data-cmd="group"]')

    expect(groups()).toEqual(['Kalender: Arbeit', 'Kalender: Privat'])
    expect(app.$$('.tbar.grp .tchip').map((chip) => chip.textContent)).toEqual(['Kalender'])
    expect(app.text('.ttable tr.tgrp .n')).toBe('5')

    await app.click('.tbar.grp .tchip button')

    expect(groups()).toEqual([])
    expect(app.$('.tbar.grp')).toBeNull()
  })

  it('klappt eine Gruppe zu und alle auf einmal', async () => {
    await open()

    await app.click('.ttable tr.tgrp[data-path="due:today"] button')
    expect(titles()).not.toContain('Offerte Beispiel AG senden')
    expect(
      app.$('.ttable tr.tgrp[data-path="due:today"] button')?.getAttribute('aria-expanded'),
    ).toBe('false')

    await app.click('.tbar.grp [data-act="collapse-all"]')
    expect(titles()).toEqual([])
    expect(groups()).toHaveLength(4)

    await app.click('.tbar.grp [data-act="expand-all"]')
    expect(titles()).toHaveLength(5)
  })

  it('blendet eine Spalte über ihr Menü aus', async () => {
    await open()

    await app.click('th[data-col="percent"] .cm')
    await app.click('.tmenu [data-cmd="hide"]')

    expect(app.$('th[data-col="percent"]')).toBeNull()
    expect(app.taskView().columns.find((column) => column.id === 'percent')?.visible).toBe(false)
  })

  it('schliesst das Menü mit Escape und gibt den Fokus zurück', async () => {
    await open()
    await app.click('th[data-col="due"] .cm')

    await press('Escape')

    expect(app.$('.tmenu')).toBeNull()
    expect(document.activeElement).toBe(app.$('th[data-col="due"] .cm'))
  })
})

describe('Tab «Linus-Aufgaben»: Tabellen-Menü und Spalten', () => {
  it('bietet im Zahnrad Ansicht, Spalten, Zurücksetzen und Aktualisieren', async () => {
    await open()

    await app.click('.tb [data-act="table-menu"]')

    expect(menu()).toEqual([
      'Einfache Ansicht',
      'Volle Ansicht',
      'Spalten Anzeige anpassen …',
      'Ansicht zurücksetzen',
      'Nur Filter zurücksetzen',
      'Nur Gruppierung und Sortierung zurücksetzen',
      'Aktualisieren',
      'Einstellungen …',
    ])
    expect(app.$('.tmenu [data-cmd="full"]')?.getAttribute('aria-checked')).toBe('true')
    expect(app.$<HTMLButtonElement>('.tmenu [data-cmd="reset-filters"]')?.disabled).toBe(true)
    expect(app.$<HTMLButtonElement>('.tmenu [data-cmd="reset-order"]')?.disabled).toBe(false)
  })

  it('zeigt in der einfachen Ansicht weder Filterzeile noch Gruppen', async () => {
    await open()

    await app.click('.tb [data-act="table-menu"]')
    await app.click('.tmenu [data-cmd="simple"]')

    expect(app.$('.ttable tr.tfl')).toBeNull()
    expect(groups()).toEqual([])
    expect(app.$('.tbar.grp')).toBeNull()
    expect(titles()).toHaveLength(5)
    expect(app.taskView().mode).toBe('simple')
  })

  it('setzt Gruppierung und Sortierung zurück', async () => {
    await open()

    await app.click('.tb [data-act="table-menu"]')
    await app.click('.tmenu [data-cmd="reset-order"]')

    expect(groups()).toEqual([])
    expect(app.taskView()).toMatchObject({ sort: [], group: [] })
  })

  it('liest die Aufgaben mit «Aktualisieren» neu', async () => {
    await open()
    const before = app.source.callsOf('getTaskRows').length

    await app.click('.tb [data-act="table-menu"]')
    await app.click('.tmenu [data-cmd="refresh"]')

    expect(app.source.callsOf('getTaskRows').length).toBe(before + 1)
    expect(app.text('.toast .msg')).toBe('Aufgaben neu gelesen.')
  })

  it('meldet ein gescheitertes Neulesen nur als Fehler und nimmt ihn nach dem gelungenen weg', async () => {
    await open()
    const messages = () => app.$$('.toast .msg').map((message) => message.textContent)
    const refresh = async () => {
      await app.click('.tb [data-act="table-menu"]')
      await app.click('.tmenu [data-cmd="refresh"]')
    }
    const read = app.source.getTaskRows
    app.source.getTaskRows = () => Promise.reject(new Error('Server nicht erreichbar'))
    await refresh()
    expect(messages()).toEqual(['Die Aufgaben liessen sich nicht lesen. (Server nicht erreichbar)'])

    app.source.getTaskRows = read
    await refresh()

    expect(messages()).toEqual(['Aufgaben neu gelesen.'])
  })

  it('öffnet über «Einstellungen …» den Dialog der Einstellungen', async () => {
    await open()

    await app.click('.tb [data-act="table-menu"]')
    await app.click('.tmenu [data-cmd="settings"]')

    expect(app.$('.dlg.setd')).not.toBeNull()
  })

  it('blendet im Dialog «Spalten Anzeige anpassen» Spalten ein und verschiebt sie', async () => {
    await open()
    await app.click('.tb [data-act="table-menu"]')
    await app.click('.tmenu [data-cmd="columns"]')
    const shown = () =>
      app.$$('.ttable thead tr:first-child th[data-col]').map((th) => th.dataset.col)

    expect(app.text('.dlg.tcols h2')).toBe('Spalten Anzeige anpassen')
    expect(app.$$('.dlg.tcols li label').map((line) => line.textContent)).toEqual([
      'Aufgabe',
      'Fällig',
      'Kalender',
      'Status',
      '% erledigt',
      'Wiederholung',
      'Wartet auf',
      'Aus Mail',
      'Erinnerung',
      'Erledigt am',
      'Geändert',
    ])

    await app.click('.dlg.tcols li[data-col="mail"] input')
    expect(shown()).toContain('mail')

    await app.click('.dlg.tcols li[data-col="due"] [data-move="up"]')
    expect(shown().slice(0, 2)).toEqual(['due', 'title'])
    expect(
      app.$<HTMLButtonElement>('.dlg.tcols li[data-col="due"] [data-move="up"]')?.disabled,
    ).toBe(true)

    await app.click('.dlg.tcols [data-act="close"]')
    expect(app.$('.dlg.tcols')).toBeNull()
    expect(
      app
        .taskView()
        .columns.slice(0, 2)
        .map((column) => column.id),
    ).toEqual(['due', 'title'])
  })

  it('ordnet die Spalten im Dialog mit dem Griff', async () => {
    await open()
    await app.click('.tb [data-act="table-menu"]')
    await app.click('.tmenu [data-cmd="columns"]')
    const grip = app.$<HTMLElement>('.dlg.tcols li[data-col="status"] .grip') as HTMLElement
    const first = (app.$('.dlg.tcols li') as HTMLElement).getBoundingClientRect()
    const point = async (kind: string, y: number) => {
      grip.dispatchEvent(
        new PointerEvent(kind, {
          bubbles: true,
          clientX: first.left + 10,
          clientY: y,
          pointerId: 1,
        }),
      )
      await app.settled()
    }

    await point('pointerdown', grip.getBoundingClientRect().top + 4)
    await point('pointermove', first.top + 4)
    await point('pointerup', first.top + 4)

    expect(
      app
        .taskView()
        .columns.slice(0, 3)
        .map((column) => column.id),
    ).toEqual(['status', 'title', 'due'])
    expect(app.$('.dlg.tcols li.drag')).toBeNull()
  })

  it('stellt mit Doppelklick auf den Griff die Standardbreite wieder her', async () => {
    const start = startView()
    await open(
      withView({
        columns: start.columns.map((column) =>
          column.id === 'title' ? { ...column, width: 400 } : column,
        ),
      }),
    )
    const width = () => app.$<HTMLElement>('.ttable col[data-col="title"]')?.style.width

    expect(width()).toBe('400px')
    app.$('th[data-col="title"] .trz')?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    await app.settled()

    expect(width()).toBe('234px')
    expect(app.taskView().columns[0]?.width).toBeNull()
  })

  it('ändert die Breite beim Ziehen am Griff', async () => {
    await open()
    const grip = app.$<HTMLElement>('th[data-col="due"] .trz') as HTMLElement
    const point = (kind: string, x: number) =>
      grip.dispatchEvent(
        new PointerEvent(kind, { bubbles: true, clientX: x, pointerId: 1, button: 0 }),
      )

    point('pointerdown', 500)
    point('pointermove', 560)
    point('pointerup', 560)
    await app.settled()

    expect(app.$<HTMLElement>('.ttable col[data-col="due"]')?.style.width).toBe('219px')
    expect(app.taskView().columns.find((column) => column.id === 'due')?.width).toBe(219)
  })

  describe('Spalten am Spaltenkopf ziehen (K12.12)', () => {
    const head = (id: string) =>
      app.$<HTMLElement>(`.ttable thead tr:first-child th[data-col="${id}"]`) as HTMLElement
    const handle = (id: string) => head(id).querySelector<HTMLElement>('.st') as HTMLElement
    /** Ein Punkt im Spaltenkopf: `part` 0 ist seine linke Kante, 1 seine rechte */
    const inside = (id: string, part: number): Point => {
      const box = head(id).getBoundingClientRect()
      return { x: box.left + box.width * part, y: box.top + box.height / 2 }
    }
    const shown = () =>
      app.$$('.ttable thead tr:first-child th[data-col]').map((th) => th.dataset.col)
    const stored = () => app.taskView().columns.map((column) => column.id)
    async function carry(id: string, to: Point): Promise<void> {
      pointerDown(handle(id))
      moveTo(to)
      await app.settled()
    }
    async function drop(to: Point): Promise<void> {
      release(to)
      await app.settled()
    }

    it('stellt die gezogene Spalte vor die Spalte, in deren linker Hälfte sie fällt, und merkt es', async () => {
      await open()

      await carry('status', inside('title', 0.2))
      await drop(inside('title', 0.2))

      expect(shown().slice(0, 4)).toEqual(['status', 'title', 'due', 'calendar'])
      expect(stored().slice(0, 4)).toEqual(['status', 'title', 'due', 'calendar'])
      expect(
        [...(row('offerte')?.querySelectorAll<HTMLElement>('td[data-col]') ?? [])].map(
          (cell) => cell.dataset.col,
        ),
      ).toEqual(shown())
    })

    it('stellt sie hinter die Spalte, in deren rechter Hälfte sie fällt', async () => {
      await open()

      await carry('title', inside('calendar', 0.8))
      await drop(inside('calendar', 0.8))

      expect(shown().slice(0, 4)).toEqual(['due', 'calendar', 'title', 'status'])
    })

    it('zeigt beim Ziehen die Spalte und die Kante, an die sie fällt', async () => {
      await open()

      await carry('status', inside('due', 0.2))

      expect(head('status').classList.contains('drag')).toBe(true)
      expect(head('due').classList.contains('dropb')).toBe(true)
      expect(app.$('.ttable')?.classList.contains('moving')).toBe(true)

      moveTo(inside('due', 0.8))
      await app.settled()

      // In der rechten Hälfte von «Fällig»: Die Kante ist die linke der nächsten Spalte
      expect(head('due').classList.contains('dropb')).toBe(false)
      expect(head('calendar').classList.contains('dropb')).toBe(true)

      moveTo({ x: inside('modified', 1).x + 40, y: inside('modified', 1).y })
      await app.settled()

      expect(head('modified').classList.contains('dropa')).toBe(true)

      await drop(inside('due', 0.8))

      expect(app.$('.ttable th.drag, .ttable th.dropa, .ttable th.dropb')).toBeNull()
      expect(app.$('.ttable')?.classList.contains('moving')).toBe(false)
    })

    it('sortiert nach dem Ziehen nicht, auch wenn der Klick noch auf dem Spaltenkopf landet', async () => {
      await open()
      const sort = app.taskView().sort

      await carry('status', inside('title', 0.2))
      // Der Browser schickt den Klick gleich nach dem Loslassen
      release(inside('title', 0.2))
      handle('status').click()
      await app.settled()

      expect(shown()[0]).toBe('status')
      expect(app.taskView().sort).toEqual(sort)

      await app.click('th[data-col="status"] .st')

      expect(app.taskView().sort).toEqual([{ id: 'status', desc: false }])
    })

    it('sortiert beim nächsten Klick wieder, wenn das Loslassen keinen Klick brachte', async () => {
      await open()

      await carry('status', inside('title', 0.2))
      await drop(inside('title', 0.2))
      await new Promise((resolve) => setTimeout(resolve, 0))
      await app.click('th[data-col="status"] .st')

      expect(app.taskView().sort).toEqual([{ id: 'status', desc: false }])
    })

    it('nimmt einen Ruck von wenigen Pixeln als Klick: Die Spalte bleibt, sortiert wird', async () => {
      await open()
      const before = shown()
      const from = pointerDown(handle('status'))

      moveTo({ x: from.x + 3, y: from.y })
      await app.settled()

      expect(app.$('.ttable th.drag')).toBeNull()

      await drop({ x: from.x + 3, y: from.y })
      await app.click('th[data-col="status"] .st')

      expect(shown()).toEqual(before)
      expect(app.taskView().sort).toEqual([{ id: 'status', desc: false }])
    })

    it('bricht mit Esc ab', async () => {
      await open()
      const before = stored()

      await carry('status', inside('title', 0.2))
      await press('Escape', document.body)

      expect(app.$('.ttable th.drag, .ttable th.dropb')).toBeNull()

      await drop(inside('title', 0.2))

      expect(stored()).toEqual(before)
    })

    it('zieht nicht mit der rechten Maustaste', async () => {
      await open()
      const before = stored()
      const from = pointerDown(handle('status'), undefined, { button: 2, buttons: 2 })

      moveTo(inside('title', 0.2))
      await app.settled()

      expect(app.$('.ttable th.drag')).toBeNull()

      await drop(inside('title', 0.2))

      expect(from.x).toBeGreaterThan(0)
      expect(stored()).toEqual(before)
    })

    it('schiebt die Spalte mit Alt und Pfeiltaste um eine Stelle; der Fokus bleibt auf ihr', async () => {
      await open()
      const key = async (name: string) => {
        document.activeElement?.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: name,
            altKey: true,
            bubbles: true,
            cancelable: true,
          }),
        )
        await app.settled()
      }
      handle('due').focus()

      await key('ArrowRight')

      expect(shown().slice(0, 3)).toEqual(['title', 'calendar', 'due'])
      expect(document.activeElement).toBe(handle('due'))

      await key('ArrowLeft')
      await key('ArrowLeft')

      expect(shown().slice(0, 3)).toEqual(['due', 'title', 'calendar'])
      expect(stored().slice(0, 3)).toEqual(['due', 'title', 'calendar'])
      expect(document.activeElement).toBe(handle('due'))
    })

    it('lässt die Pfeiltaste ohne Alt in Ruhe', async () => {
      await open()
      const before = stored()
      handle('due').focus()

      await press('ArrowRight')

      expect(stored()).toEqual(before)
    })

    it('nennt das Ziehen im Hinweis des Spaltenkopfs', async () => {
      await open()

      expect(handle('due').title).toBe(
        'Sortieren · mit Umschalt: weitere Spalte dazu · Ziehen oder Alt+Pfeiltaste: Spalte verschieben',
      )
    })
  })
})

describe('Tab «Linus-Aufgaben»: mit Aufgaben arbeiten', () => {
  it('hakt eine Aufgabe über den runden Haken ab und bietet «Rückgängig»', async () => {
    await open()

    await app.click('.ttable tr.trow[data-id="belege"] .tbox')

    expect(app.source.callsOf('modifyItem').at(-1)?.[1]).toMatchObject({ isCompleted: true })
    expect(titles()).not.toContain('Belege sortieren')
    expect(app.text('.toast .msg')).toBe('Erledigt: Belege sortieren')
    expect(app.text('.tside .tview[data-view="done"] .n')).toBe('2')
  })

  it('öffnet eine erledigte Aufgabe wieder', async () => {
    await open()
    await app.click('.tside .tview[data-view="done"]')

    expect(app.$('.ttable tr.trow.done .tbox')?.getAttribute('aria-checked')).toBe('true')
    await app.click('.ttable tr.trow[data-id="rueckruf"] .tbox')

    expect(app.source.callsOf('modifyItem').at(-1)?.[1]).toMatchObject({ isCompleted: false })
    expect(titles()).toEqual([])
  })

  it('rückt eine Serie nach dem Abhaken auf die nächste Fälligkeit und meldet es', async () => {
    await open(flat())

    await app.click('.ttable tr.trow[data-id="serie"] .tbox')
    await app.settled()

    const [ref, changes, options] = app.source.callsOf('modifyItem').at(-1) ?? []
    expect(ref).toMatchObject({ id: 'serie', recurrenceId: '2027-01-15' })
    expect(changes).toMatchObject({ isCompleted: true })
    expect(options).toMatchObject({ scope: 'this' })
    expect(cell('serie', 'due')).toBe('Fr. 22.01.2027')
    // Eine Aktion, eine Meldung: Das allgemeine «Erledigt: …» steht nicht auch noch da
    expect(app.$$('.toast .msg').map((message) => message.textContent)).toEqual([
      '«Wochenbericht» erledigt · nächste Fälligkeit Fr. 22.01.2027',
    ])

    await app.click('.toast [data-act="undo"]')
    await app.settled()

    expect(cell('serie', 'due')).toBe('Fr. 15.01.2027')
  })

  it('öffnet die Aufgabe mit einem Klick im seitlichen Feld', async () => {
    await open()

    await app.click('.ttable tr.trow[data-id="muster"] td[data-col="title"]')

    expect(app.$<HTMLInputElement>('.panel input.ttl')?.value).toBe('Muster bestellen')
    expect(row('muster')?.classList.contains('open')).toBe(true)
  })

  it('öffnet mit «Neue Aufgabe» das Feld für eine neue Aufgabe', async () => {
    await open()

    await app.click('.tb [data-act="new-task"]')
    await type('.panel input.ttl', 'Probe anlegen')
    await app.click('.panel [data-act="save"]')

    expect(app.source.callsOf('addItem').at(-1)?.[0]).toMatchObject({
      type: 'task',
      title: 'Probe anlegen',
    })
    expect(titles()).toContain('Probe anlegen')
  })

  it('wählt mit Strg+Klick mehrere Aufgaben und erledigt sie zusammen', async () => {
    await open()
    const pick = async (id: string) => {
      row(id)
        ?.querySelector('td[data-col="title"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }))
      await app.settled()
    }

    await pick('belege')
    await pick('bericht')

    expect(app.$('.panel')).toBeNull()
    expect(app.$$('.ttable tr.trow.sel').map((line) => line.dataset.id)).toEqual([
      'belege',
      'bericht',
    ])
    expect(app.text('.tbulk .cnt')).toBe('2 ausgewählt')

    await app.click('.tbulk [data-act="bulk-done"]')

    expect(titles()).not.toContain('Belege sortieren')
    expect(titles()).not.toContain('Bericht lesen')
    expect(app.text('.toast .msg')).toBe('2 Aufgaben erledigt.')
    expect(app.$('.tbulk')).toBeNull()

    await app.click('.toast [data-act="undo"]')
    await app.settled()

    expect(titles()).toContain('Belege sortieren')
    expect(titles()).toContain('Bericht lesen')
  })

  it('bietet nach dem Erledigen kein «Rückgängig», wenn eine der Aufgaben inzwischen geändert wurde', async () => {
    await open()
    for (const id of ['belege', 'bericht']) {
      row(id)
        ?.querySelector('td[data-col="title"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }))
      await app.settled()
    }
    const finish = app.source.holdWrites('bericht')
    await app.click('.tbulk [data-act="bulk-done"]')
    await app.click('.tside .tview[data-view="done"]')
    await app.click('.ttable tr.trow[data-id="belege"] .tbox')
    finish()
    await app.settled()

    const offers = app
      .$$('.toast')
      .map((toast) => [
        toast.querySelector('.msg')?.textContent,
        toast.querySelector('[data-act="undo"]') !== null,
      ])
    expect(offers).toEqual([
      ['2 Aufgaben erledigt.', false],
      ['Wieder offen: Belege sortieren', true],
    ])
  })

  it('bietet zur nächsten Fälligkeit kein «Rückgängig», wenn die Serie inzwischen geändert wurde', async () => {
    await open(flat())
    const finish = app.source.holdWrites('serie')
    await app.click('.ttable tr.trow[data-id="serie"] .tbox')
    // Das Abhaken wartet weiter, das Wieder-Öffnen nicht
    app.source.holdWrites('andere Aufgabe')
    await app.click('.ttable tr.trow[data-id="serie"] .tbox')
    finish()
    await app.settled()

    const series = app
      .$$('.toast')
      .find((toast) => toast.textContent?.includes('nächste Fälligkeit'))
    expect(series).toBeDefined()
    expect(series?.querySelector('[data-act="undo"]')).toBeNull()
  })

  it('hebt die Auswahl wieder auf', async () => {
    await open()
    row('belege')
      ?.querySelector('td[data-col="title"]')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }))
    await app.settled()

    await app.click('.tbulk [data-act="bulk-clear"]')

    expect(app.$('.tbulk')).toBeNull()
    expect(app.$$('.ttable tr.trow.sel')).toEqual([])
  })

  describe('«Im Kalender zeigen» (K12.8)', () => {
    async function rightClick(id: string): Promise<void> {
      row(id)
        ?.querySelector('td[data-col="title"]')
        ?.dispatchEvent(
          new MouseEvent('contextmenu', {
            bubbles: true,
            cancelable: true,
            clientX: 300,
            clientY: 200,
          }),
        )
      await app.settled()
    }
    const lines = () =>
      app.$$('.ctx[role="menu"] [role="menuitem"]').map((line) => line.textContent)

    it('steht nicht mehr in der Fusszeile, auch wenn eine Aufgabe offen ist', async () => {
      await open()

      await app.click('.ttable tr.trow[data-id="muster"] td[data-col="title"]')

      expect(app.$('.panel')).not.toBeNull()
      expect(app.$('.tfoot [data-act="show-in-calendar"]')).toBeNull()
      expect(app.$$('.tfoot button')).toEqual([])
    })

    it('steht im Menü der Zeile und zeigt die Aufgabe im Kalender', async () => {
      await open()

      await rightClick('muster')
      expect(lines()).toContain('Im Kalender zeigen')
      await app.click('.ctx[role="menu"] [data-cmd="showInCalendar"]')

      expect(app.calendarShown.map((shown) => shown.id)).toEqual(['muster'])
      expect(app.$('.ctx[role="menu"]')).toBeNull()
      // Gezeigt wird drüben: Hier geht dafür kein Feld auf
      expect(app.$('.panel')).toBeNull()
    })

    it('fehlt im Menü einer Aufgabe ohne Termin', async () => {
      await open()

      await rightClick('bericht')

      expect(lines()).toContain('Bearbeiten …')
      expect(lines()).not.toContain('Im Kalender zeigen')
    })
  })

  it('öffnet mit einem Rechtsklick das Menü des Eintrags', async () => {
    await open()

    row('belege')
      ?.querySelector('td[data-col="title"]')
      ?.dispatchEvent(
        new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          clientX: 300,
          clientY: 200,
        }),
      )
    await app.settled()

    expect(app.$('.ctx[role="menu"] [data-cmd="toggle"]')).not.toBeNull()
  })
})

describe('Tab «Linus-Aufgaben»: Befehlsmenü (K12.9)', () => {
  const TABLE = [
    'Neue Aufgabe …',
    'Linus-Kalender öffnen',
    'Spalten Anzeige anpassen …',
    'Ansicht zurücksetzen',
    'Nur Filter zurücksetzen',
    'Nur Gruppierung und Sortierung zurücksetzen',
    'Aktualisieren',
    'Einstellungen …',
  ]
  const options = () => app.$$('.pal [role="option"]').map((line) => line.firstChild?.textContent)
  /** Ein Tastendruck dort, wo der Fokus steht; liefert, ob die Seite ihn für sich genommen hat */
  async function shortcut(): Promise<boolean> {
    const event = new KeyboardEvent('keydown', {
      key: 'P',
      ctrlKey: true,
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    })
    ;(document.activeElement ?? document.body).dispatchEvent(event)
    await app.settled()
    return event.defaultPrevented
  }
  async function run(label: string): Promise<void> {
    const line = app
      .$$('.pal [role="option"]')
      .find((candidate) => candidate.firstChild?.textContent === label)
    if (!line) throw new Error(`Kein Befehl «${label}»`)
    line.click()
    await app.settled()
  }
  const openTask = (id: string) =>
    app.click(`.ttable tr.trow[data-id="${id}"] td[data-col="title"]`)

  it('öffnet sich mit Ctrl+Shift+P und bietet ohne Wahl, was die Tabelle betrifft', async () => {
    await open()

    expect(await shortcut()).toBe(true)

    expect(app.$('.pal[role="dialog"]')?.getAttribute('aria-label')).toBe('Befehle')
    expect(app.text('.pal .cx')).toBe('Nichts gewählt')
    expect(options()).toEqual(alphabetical(TABLE))
    expect(document.activeElement).toBe(app.$('.pal input'))
  })

  it('öffnet sich auch über den Knopf «Befehle» in der Kopfzeile', async () => {
    await open()
    const button = app.$<HTMLElement>('.tb [data-act="commands"]')
    expect(button?.title).toBe('Befehle (Ctrl+Shift+P)')

    await app.click('.tb [data-act="commands"]')

    expect(options()).toEqual(alphabetical(TABLE))
  })

  it('öffnet sich, wenn das Kürzel ausserhalb der Seite gedrückt wurde', async () => {
    await open()

    await app.openTasksMenu()

    expect(options()).toEqual(alphabetical(TABLE))
  })

  it('öffnet sich nicht über einem anderen Dialog', async () => {
    await open()
    await app.click('.tb [data-act="table-menu"]')
    await app.click('.tmenu [data-cmd="settings"]')

    await shortcut()

    expect(app.$('.pal')).toBeNull()
  })

  it('schliesst mit Escape, ohne etwas zu tun', async () => {
    await open()
    await shortcut()

    app
      .$('.pal input')
      ?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await app.settled()

    expect(app.$('.pal')).toBeNull()
    expect(app.$('.panel')).toBeNull()
  })

  it('wirkt auf die Aufgabe im seitlichen Feld: «Im Kalender zeigen»', async () => {
    await open()
    await openTask('muster')

    await shortcut()
    expect(app.text('.pal .cx')).toBe('Aufgabe: Muster bestellen')
    expect(options()).toContain('Im Kalender zeigen')
    await run('Im Kalender zeigen')

    expect(app.calendarShown.map((shown) => shown.id)).toEqual(['muster'])
    expect(app.$('.pal')).toBeNull()
  })

  it('wirkt auf die eine gewählte Zeile, wenn kein Feld offen ist: «Erledigt»', async () => {
    await open()
    row('belege')
      ?.querySelector('td[data-col="title"]')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }))
    await app.settled()

    await shortcut()
    expect(app.text('.pal .cx')).toBe('Aufgabe: Belege sortieren')
    await run('Erledigt')

    expect(app.source.callsOf('modifyItem')[0]?.slice(0, 2)).toEqual([
      { calendarId: 'work', id: 'belege', recurrenceId: null },
      { isCompleted: true },
    ])
  })

  it('wirkt auf nichts, solange mehrere Zeilen gewählt sind', async () => {
    await open()
    for (const id of ['belege', 'offerte']) {
      row(id)
        ?.querySelector('td[data-col="title"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }))
    }
    await app.settled()

    await shortcut()

    expect(app.text('.pal .cx')).toBe('Nichts gewählt')
    expect(options()).toEqual(alphabetical(TABLE))
  })

  it('«Neue Aufgabe …» öffnet das seitliche Feld für eine neue Aufgabe', async () => {
    await open()
    await shortcut()

    await run('Neue Aufgabe …')

    expect(app.$('.pal')).toBeNull()
    expect(app.text('.panel .ph .seg [aria-pressed="true"]')).toBe('Aufgabe')
    expect(app.$<HTMLInputElement>('.panel input.ttl')?.value).toBe('')
  })

  it('«Einstellungen …» öffnet den Dialog der Einstellungen', async () => {
    await open()
    await shortcut()

    await run('Einstellungen …')

    expect(app.$('.dlg.setd')).not.toBeNull()
  })

  it('«Spalten Anzeige anpassen …» öffnet den Dialog der Spalten', async () => {
    await open()
    await shortcut()

    await run('Spalten Anzeige anpassen …')

    expect(app.$('.dlg.tcols')).not.toBeNull()
  })

  it('«Nur Filter zurücksetzen» leert Suche und Spaltenfilter, die Sortierung bleibt', async () => {
    await open(
      flat({ search: 'muster', filter: { calendar: 'priv' }, sort: [{ id: 'title', desc: true }] }),
    )
    expect(titles()).toEqual(['Muster bestellen'])
    await shortcut()

    await run('Nur Filter zurücksetzen')

    expect(titles()).toHaveLength(6)
    expect(app.taskView()).toMatchObject({
      search: '',
      filter: {},
      sort: [{ id: 'title', desc: true }],
    })
  })

  it('«Nur Gruppierung und Sortierung zurücksetzen» lässt die Filter stehen', async () => {
    await open(flat({ search: 'muster', sort: [{ id: 'title', desc: true }], group: ['calendar'] }))
    expect(groups()).toEqual(['Kalender: Arbeit', 'Kalender: Privat'])
    await shortcut()

    await run('Nur Gruppierung und Sortierung zurücksetzen')

    expect(groups()).toEqual([])
    expect(titles()).toEqual(['Muster bestellen', 'Rückruf Muster'])
    expect(app.taskView()).toMatchObject({ search: 'muster', sort: [], group: [] })
  })

  it('«Ansicht zurücksetzen» stellt Spalten, Filter und Reihenfolge wie am Anfang', async () => {
    const start = startView()
    await open(
      flat({
        search: 'muster',
        columns: start.columns.map((column) =>
          column.id === 'title' ? { ...column, width: 400 } : column,
        ),
      }),
    )
    await shortcut()

    await run('Ansicht zurücksetzen')

    expect(app.taskView().search).toBe('')
    expect(app.taskView().columns).toEqual(start.columns)
    expect(app.taskView().group).toEqual(start.group)
  })

  it('«Aktualisieren» liest die Aufgaben neu und sagt es', async () => {
    await open()
    const before = app.source.callsOf('getTaskRows').length
    await shortcut()

    await run('Aktualisieren')

    expect(app.source.callsOf('getTaskRows').length).toBeGreaterThan(before)
    expect(app.text('.toast .msg')).toBe('Aufgaben neu gelesen.')
  })

  it('«Linus-Kalender öffnen» holt den Kalender-Tab nach vorn', async () => {
    await open()
    await shortcut()

    await run('Linus-Kalender öffnen')

    expect(app.tabsOpened).toEqual(['calendar'])
    expect(app.$('.pal')).toBeNull()
  })

  it('zeigt die Befehle der anderen Linus-Add-ins und schickt die Wahl an ihr Add-in (K12.14)', async () => {
    const SEARCH = 'search-addin@lod911'
    await open({
      siblingCommands: {
        [SEARCH]: { name: 'Linus-Suche', commands: [{ id: 'new-tab', title: 'Neuer Such-Tab' }] },
      },
    })
    await shortcut()

    expect(options()).toEqual([...alphabetical(TABLE), 'Neuer Such-Tab'])
    expect(app.$$('.pal .list .grp').map((line) => line.textContent)).toEqual([
      'Linus-Kalender',
      'Linus-Suche',
    ])

    await run('Neuer Such-Tab')

    expect(app.siblingRuns).toEqual([[SEARCH, 'new-tab']])
    expect(app.$('.pal')).toBeNull()
  })
})

describe('Tab «Linus-Aufgaben»: eine Aufgabe von aussen zeigen (K12.15)', () => {
  const NOTE = 'Ansicht «Alle Aufgaben» ohne Suche und Filter: So ist die Aufgabe zu sehen.'
  const found = (id: string) => {
    const wanted = tasks().find((entry) => entry.id === id)
    if (!wanted) throw new Error(`Keine Aufgabe: ${id}`)
    return wanted
  }
  const show = (wanted: Item) => app.show(wanted, 'plan', true)
  const fieldTitle = () => app.$<HTMLInputElement>('.panel [data-f="title"]')?.value ?? null

  it('öffnet das Feld der Aufgabe und hebt ihre Zeile hervor; die Ansicht bleibt', async () => {
    await open()

    await show(found('offerte'))

    expect(fieldTitle()).toBe('Offerte Beispiel AG senden')
    expect(row('offerte')?.classList.contains('open')).toBe(true)
    expect(app.text('.tb .vw')).toBe('Offen')
    expect(app.$('.toast')).toBeNull()
  })

  it('wechselt auf «Alle Aufgaben», wenn die Ansicht die Aufgabe verdeckt, und sagt es', async () => {
    await open()
    expect(row('rueckruf')).toBeNull()

    await show(found('rueckruf'))

    expect(app.text('.tb .vw')).toBe('Alle Aufgaben')
    expect(row('rueckruf')?.classList.contains('open')).toBe(true)
    expect(fieldTitle()).toBe('Rückruf Muster')
    expect(app.text('.toast .msg')).toBe(NOTE)
    expect(app.taskView().side.view).toBe('all')
  })

  it('leert Suche und Spaltenfilter, wenn sie die Aufgabe verdecken', async () => {
    await open(withView({ search: 'bericht', filter: { title: 'lesen' } }))
    expect(titles()).toEqual(['Bericht lesen'])

    await show(found('offerte'))

    expect(app.$<HTMLInputElement>('.tsearch')?.value).toBe('')
    expect(app.$<HTMLInputElement>('.tfl input[data-filter="title"]')?.value).toBe('')
    expect(row('offerte')?.classList.contains('open')).toBe(true)
    expect(app.text('.toast .msg')).toBe(NOTE)
  })

  it('klappt die Gruppe auf, unter der die Aufgabe liegt; Suche und Ansicht bleiben', async () => {
    await open(withView({ collapsed: ['due:today'] }))
    expect(row('offerte')).toBeNull()

    await show(found('offerte'))

    expect(row('offerte')?.classList.contains('open')).toBe(true)
    expect(app.text('.tb .vw')).toBe('Offen')
    expect(app.$('.toast')).toBeNull()
    expect(app.taskView().collapsed).toEqual([])
  })

  it('zeigt bei einer Serie ihre eine Zeile, gleich welches Vorkommen verlangt ist', async () => {
    await open()
    const last = tasks().find((entry) => entry.recurrenceId === '2027-01-22')
    if (!last) throw new Error('Vorkommen fehlt')

    await show(last)

    expect(row('serie')?.classList.contains('open')).toBe(true)
    expect(fieldTitle()).toBe('Wochenbericht')
  })

  it('rollt die Zeile ins Bild', async () => {
    const many = Array.from({ length: 120 }, (_, index) =>
      task(`Ablage ${String(index).padStart(3, '0')}`, { id: `ablage-${index}`, ...due(20) }),
    )
    await open({ items: [...tasks(), ...many], ...flat() })
    const wanted = many.at(-1)
    if (!wanted) throw new Error('Aufgabe fehlt')
    expect(row(wanted.id)?.getBoundingClientRect().top).toBeGreaterThan(window.innerHeight)

    await show(wanted)

    const box = row(wanted.id)?.getBoundingClientRect()
    expect(box?.top).toBeGreaterThanOrEqual(0)
    expect(box?.bottom).toBeLessThanOrEqual(window.innerHeight)
  })

  it('wartet auf eine Aufgabe, die der Tab noch nicht gelesen hat, und zeigt sie dann', async () => {
    await open()
    const fresh = task('Angebot nachfassen', { id: 'angebot', ...due(13) })

    await show(fresh)
    expect(app.$('.panel')).toBeNull()
    app.source.items.push(fresh)
    app.source.emit({ what: 'added', item: fresh })
    await app.settled()

    expect(fieldTitle()).toBe('Angebot nachfassen')
    expect(row('angebot')?.classList.contains('open')).toBe(true)
  })

  it('zeigt jede Aufgabe nur einmal: Das geschlossene Feld bleibt zu', async () => {
    await open()
    await show(found('offerte'))

    await app.click('.panel [data-act="cancel"]')
    app.source.emit({ what: 'modified', item: found('belege') })
    await app.settled()

    expect(app.$('.panel')).toBeNull()
  })
})

describe('Tab «Linus-Aufgaben»: gemerkte Ansicht und Störungen', () => {
  it('beginnt mit der gemerkten Ansicht', async () => {
    const start = startView()
    await open(
      withView({
        mode: 'simple',
        search: 'bericht',
        sort: [{ id: 'title', desc: true }],
        side: { ...start.side, view: 'all' },
        sideOpen: false,
      }),
    )

    expect(app.$('.tside')).toBeNull()
    expect(app.$<HTMLInputElement>('.tsearch')?.value).toBe('bericht')
    expect(titles()).toEqual(['Wochenbericht', 'Bericht lesen'])
    expect(app.text('.tb .vw')).toBe('Alle Aufgaben')
  })

  it('zeigt Aufgaben abgeschalteter Kalender nicht zur Wahl', async () => {
    await open({
      calendars: [calendar(), calendar({ id: 'home', name: 'Privat', supportsTasks: false })],
    })

    expect(app.$$('.tside .tchk[data-calendar]').map((line) => line.textContent)).toEqual([
      'Arbeit',
    ])
  })

  it('sagt, wenn sich die Aufgaben eines Kalenders nicht lesen liessen', async () => {
    await open()
    const read = app.source.getTaskRows
    app.source.getTaskRows = async () =>
      (await read()).map((entry) =>
        entry.calendarId === 'home'
          ? { ...entry, items: [], error: 'Server nicht erreichbar' }
          : entry,
      )
    await app.click('.tb [data-act="table-menu"]')
    await app.click('.tmenu [data-cmd="refresh"]')

    expect(app.text('.tbar.err')).toBe('Die Aufgaben liessen sich nicht lesen. (Privat)')
    expect(titles()).not.toContain('Muster bestellen')
  })
})
