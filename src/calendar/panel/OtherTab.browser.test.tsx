// Zwei Laschen: Was in der anderen angefangen ist, meldet diese, sobald hier ein neuer Eintrag
// aufgeht. Die Gegenseite ist eine Attrappe; das echte Gespräch prüft src/platform/other-tab.test.ts.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import { calendar, item } from '../../../tests/support/items'
import { press, release } from '../../../tests/support/pointer'
import { type AppOptions, at, type RenderedApp, renderApp } from '../../../tests/support/render-app'
import type { LinusTab } from '../../core/commands/commands'
import type { BegunEntry, Notice, TabPanel } from '../../core/panel/other-tab'

let app: RenderedApp
afterEach(() => app?.unmount())

/** Die andere Lasche: `begun` ist dort angefangen, `inSecond` im zweiten Hauptfenster */
function fakeTab(tab: LinusTab, begun: BegunEntry[] = [], inSecond?: BegunEntry[]) {
  const wanted: Notice[] = []
  /** Was diese Seite von sich gemeldet hat */
  const told: BegunEntry[][] = []
  let panel: TabPanel | null = null
  const pages = new Map([['drüben', begun]])
  if (inSecond) pages.set('zweite', inSecond)
  const hear = (page: string, isAnswer: boolean) =>
    panel?.heard({ page, tab, begun: pages.get(page) ?? [] }, isAnswer)
  const fake = {
    wanted,
    told,
    services: {
      connect: (connected: TabPanel) => {
        panel = connected
        return () => {
          panel = null
        }
      },
      changed: () => void told.push(panel?.begun() ?? []),
      ask: () =>
        void setTimeout(() => {
          for (const page of pages.keys()) hear(page, true)
        }),
      bringBack: (notice: Notice) => void wanted.push(notice),
    },
    /** Drüben ändert sich, was angefangen ist */
    change: async (next: BegunEntry[], page = 'drüben') => {
      pages.set(page, next)
      hear(page, false)
      await app.settled()
    },
    /** Drüben antwortet niemand auf «Zurückholen» */
    staySilent: async () => {
      panel?.unanswered()
      await app.settled()
    },
    /** Drüben hat der User «Zurückholen» gedrückt */
    bringBack: async (index = 0) => {
      panel?.show(panel.begun()[index]?.operation ?? '')
      await app.settled()
    },
  }
  return fake
}
const begunEntry = (operation: string, title: string): BegunEntry => ({
  operation,
  text: `«${title}» ist noch nicht gespeichert.`,
  isSaving: false,
})
const letter = begunEntry('brief', 'Brief')
const report = begunEntry('bericht', 'Bericht')
const saving = (entry: BegunEntry): BegunEntry => ({ ...entry, isSaving: true })

const start = async (tab: ReturnType<typeof fakeTab>, options: AppOptions = {}) => {
  app = await renderApp({
    items: [item({ id: 'sitzung', title: 'Sitzung', startMs: at(12, 9), endMs: at(12, 10) })],
    otherTab: tab.services,
    ...options,
  })
}
const field = (name: string) => app.$<HTMLInputElement>(`.panel [data-f="${name}"]`)
async function type(name: string, value: string): Promise<void> {
  const input = field(name)
  if (!input) throw new Error(`Kein Feld «${name}»`)
  input.focus()
  input.value = value
  input.dispatchEvent(new InputEvent('input', { bubbles: true }))
  await app.settled()
}
const openNew = (kind: 'event' | 'task') => app.click(`.tb [data-act="new-${kind}"]`)
const kept = () => app.$$('.toast.kept .msg').map((message) => message.textContent)
const CLOSE = '.toast.kept .x'
const BRING_BACK = '.toast.kept [data-act="more"]'
const SAVE = '.panel [data-act="save"]'

describe('Angefangenes in der anderen Lasche', () => {
  it.each(['event', 'task'] as const)(
    'steht als Meldung da, wenn hier ein neuer Eintrag aufgeht: %s',
    async (kind) => {
      await start(fakeTab('tasks', [letter, report]))

      await openNew(kind)

      expect(field('title')?.value).toBe('')
      expect(kept().toSorted()).toEqual([report.text, letter.text])
    },
  )

  it('bleibt still, solange hier kein neuer Eintrag aufgeht', async () => {
    const tab = fakeTab('tasks')
    await start(tab)
    await openNew('event')

    await tab.change([letter])
    release(press(app.$('[data-item="sitzung"]') as HTMLElement))
    await app.settled()

    expect(field('title')?.value).toBe('Sitzung')
    expect(kept()).toEqual([])
  })

  it('wird bei jedem weiteren neuen Eintrag nicht nochmals gemeldet', async () => {
    await start(fakeTab('tasks', [letter]))
    await openNew('event')
    await openNew('task')
    expect(kept()).toEqual([letter.text])

    await app.click(CLOSE)
    await openNew('event')

    expect(kept()).toEqual([])
  })

  it('verschwindet, sobald der Eintrag drüben gespeichert, verworfen oder die Lasche zu ist', async () => {
    const tab = fakeTab('tasks', [letter, report])
    await start(tab)
    await openNew('event')

    await tab.change([report])
    expect(kept()).toEqual([report.text])
    await tab.change([])

    expect(kept()).toEqual([])
  })

  it('× schliesst nur die Meldung und sagt es', async () => {
    const tab = fakeTab('tasks', [letter])
    await start(tab)
    await openNew('event')
    const label = 'Nur die Meldung schliessen, der Eintrag bleibt in Linus-Aufgaben'
    expect(app.$(CLOSE)?.getAttribute('aria-label')).toBe(label)
    expect(app.$(CLOSE)?.title).toBe(label)

    await app.click(CLOSE)

    expect(kept()).toEqual([])
    expect(tab.wanted).toEqual([])
  })

  it('«Zurückholen» bittet die andere Lasche um den Eintrag; danach gilt er wieder als neu', async () => {
    const tab = fakeTab('tasks', [letter])
    await start(tab)
    await openNew('event')

    await app.click(BRING_BACK)
    expect(tab.wanted).toEqual([{ page: 'drüben', operation: 'brief' }])
    expect(kept()).toEqual([])
    await openNew('event')

    expect(kept()).toEqual([letter.text])
  })

  it('steht über der Meldung zum Eintrag, der hier Platz gemacht hat', async () => {
    const tab = fakeTab('tasks', [letter])
    await start(tab)
    await openNew('event')
    await app.click(CLOSE)
    await tab.change([report])
    await type('title', 'Offerte')

    await openNew('event')

    expect(kept()).toEqual([report.text, '«Offerte» ist noch nicht gespeichert.'])
    const closes = app.$$(CLOSE).map((button) => button.getAttribute('aria-label'))
    expect(closes[1]).toBe('Meldung schliessen')
  })

  it('gilt auch umgekehrt: In Linus-Aufgaben steht, was in Linus-Kalender angefangen ist', async () => {
    await start(fakeTab('calendar', [letter]), { tasksTab: {} })

    await openNew('task')

    expect(kept()).toEqual([letter.text])
    expect(app.$(CLOSE)?.title).toContain('Linus-Kalender')
  })

  it('steht auch da, wenn aus «Zeit finden» ein Termin wird', async () => {
    await start(fakeTab('tasks', [letter]), { settings: { startArea: 'findTime' } })
    await app.click('.wkh .dh[data-date="2027-01-13"]')
    expect(kept()).toEqual([])

    await app.click('.zs [data-act="book"]')

    expect(app.$('.panel')).not.toBeNull()
    expect(kept()).toEqual([letter.text])
  })

  it('steht auch da, wenn das Feld seinen Eintrag dupliziert', async () => {
    await start(fakeTab('tasks', [letter]))
    release(press(app.$('[data-item="sitzung"]') as HTMLElement))
    await app.settled()
    expect(kept()).toEqual([])

    await app.click('.panel [data-act="duplicate"]')

    expect(field('title')?.value).toBe('Sitzung')
    expect(kept()).toEqual([letter.text])
  })

  it('steht auch da, wenn das Kontextmenü einen Eintrag dupliziert', async () => {
    await start(fakeTab('tasks', [letter]))
    const place = { bubbles: true, cancelable: true, clientX: 300, clientY: 200 }
    app.$('[data-item="sitzung"]')?.dispatchEvent(new MouseEvent('contextmenu', place))
    await app.settled()
    const lines = app.$$<HTMLElement>('.ctx [role="menuitem"]')

    lines.find((line) => line.textContent === 'Duplizieren …')?.click()
    await app.settled()

    expect(field('title')?.value).toBe('Sitzung')
    expect(kept()).toEqual([letter.text])
  })
})

describe('Neuer Titel in der anderen Lasche, während die Meldung steht', () => {
  const offer = begunEntry('brief', 'Offerte')

  it('steht in der Meldung, an derselben Stelle', async () => {
    const tab = fakeTab('tasks', [letter, report])
    await start(tab)
    await openNew('event')
    const before = kept()
    const toasts = app.$$('.toast.kept')

    await tab.change([offer, report])

    expect(kept()).toEqual(before.map((text) => (text === letter.text ? offer.text : text)))
    expect(app.$$('.toast.kept')).toEqual(toasts)
  })

  it('wird nicht vorgelesen: Das geschähe bei jedem Tastendruck', async () => {
    const tab = fakeTab('tasks', [letter])
    await start(tab)
    await openNew('event')
    const isRead = () => app.$('.toast.kept')?.getAttribute('aria-live') !== 'off'
    // Die Meldung selbst wird vorgelesen
    expect(isRead()).toBe(true)

    await tab.change([offer])

    expect(isRead()).toBe(false)
  })

  it('bringt eine geschlossene Meldung nicht zurück', async () => {
    const tab = fakeTab('tasks', [letter])
    await start(tab)
    await openNew('event')
    await app.click(CLOSE)

    await tab.change([offer])
    await openNew('event')

    expect(kept()).toEqual([])
  })
})

describe('Ein Eintrag, der in der anderen Lasche gerade gespeichert wird', () => {
  it('ist nicht gemeldet, solange offen ist, ob es gelingt', async () => {
    const tab = fakeTab('tasks', [saving(letter), report])
    await start(tab)

    await openNew('event')
    expect(kept()).toEqual([report.text])
    await tab.change([report])

    expect(kept()).toEqual([report.text])
  })

  it('ist gemeldet, sobald das Speichern scheitert', async () => {
    const tab = fakeTab('tasks', [saving(letter)])
    await start(tab)
    await openNew('event')

    await tab.change([letter])

    expect(kept()).toEqual([letter.text])
  })

  it('behält seine Meldung, bis er gespeichert ist', async () => {
    const tab = fakeTab('tasks', [letter])
    await start(tab)
    await openNew('event')

    await tab.change([saving(letter)])
    expect(kept()).toEqual([letter.text])
    await tab.change([])

    expect(kept()).toEqual([])
  })
})

describe('Zwei Hauptfenster: die andere Lasche ist zweimal offen', () => {
  const order = begunEntry('bestellung', 'Bestellung')

  it('meldet jeden Eintrag einmal und holt ihn von seiner Seite', async () => {
    const tab = fakeTab('tasks', [letter], [report, order])
    await start(tab)

    await openNew('event')
    await openNew('task')
    expect(kept().toSorted()).toEqual([report.text, order.text, letter.text].toSorted())
    const toast = app.$$('.toast.kept').find((found) => found.textContent.includes('«Bericht»'))
    toast?.querySelector<HTMLElement>('[data-act="more"]')?.click()
    await app.settled()

    expect(tab.wanted).toEqual([{ page: 'zweite', operation: 'bericht' }])
  })

  it('nimmt mit einer geschlossenen Seite nur deren Meldungen weg', async () => {
    const tab = fakeTab('tasks', [letter], [report, order])
    await start(tab)
    await openNew('event')

    await tab.change([], 'zweite')

    expect(kept()).toEqual([letter.text])
  })
})

describe('«Zurückholen» ohne Antwort', () => {
  it('sagt, dass es nicht ging, und lässt die übrigen Meldungen, wie sie sind', async () => {
    const order = begunEntry('bestellung', 'Bestellung')
    const tab = fakeTab('tasks', [letter, report, order])
    await start(tab)
    await openNew('event')
    const [first, second, third] = kept()
    await app.click(CLOSE)
    expect(kept()).toEqual([second, third])
    await app.click(BRING_BACK)

    await tab.staySilent()

    expect(kept()).toEqual([third])
    expect(app.$$('.toast:not(.kept) .msg').map((message) => message.textContent)).toEqual([
      'Der Eintrag liess sich nicht zurückholen.',
    ])
    await openNew('event')
    expect(kept()).not.toContain(first)
  })
})

describe('Was diese Lasche der anderen sagt', () => {
  const lastTold = (tab: ReturnType<typeof fakeTab>) => tab.told.at(-1)?.map(({ text }) => text)
  const isSaving = (tab: ReturnType<typeof fakeTab>) =>
    tab.told.at(-1)?.map((entry) => entry.isSaving)

  it('nennt Angefangenes im Feld und beiseitegelegt, einen leeren Eintrag nicht', async () => {
    const tab = fakeTab('calendar')
    await start(tab, { tasksTab: {} })
    await openNew('task')
    expect(lastTold(tab)).toEqual([])

    await type('title', 'Erste')
    expect(lastTold(tab)).toEqual(['«Erste» ist noch nicht gespeichert.'])
    await openNew('task')
    // Der Editor der Beschreibung wird nachgeladen
    await vi.waitFor(() => expect(app.$('.panel .desc .dtb')).not.toBeNull())
    field('description')?.focus()
    await userEvent.keyboard('Notiz')
    await app.settled()

    expect(lastTold(tab)).toEqual([
      'Neue Aufgabe ist noch nicht gespeichert.',
      '«Erste» ist noch nicht gespeichert.',
    ])
  })

  it('nennt nicht mehr, was verworfen oder gespeichert ist', async () => {
    const tab = fakeTab('calendar')
    await start(tab, { tasksTab: {} })
    await openNew('task')
    await type('title', 'Erste')
    await openNew('task')
    await type('title', 'Zweite')

    await app.click(CLOSE)
    expect(lastTold(tab)).toEqual(['«Zweite» ist noch nicht gespeichert.'])
    await app.click('.panel [data-act="save"]')

    expect(lastTold(tab)).toEqual([])
  })

  it('zeigt auf Wunsch den beiseitegelegten Eintrag mit allen Eingaben', async () => {
    const tab = fakeTab('calendar')
    await start(tab, { tasksTab: {} })
    await openNew('task')
    await type('title', 'Erste')
    await openNew('task')
    await type('title', 'Zweite')

    await tab.bringBack(1)

    expect(field('title')?.value).toBe('Erste')
    expect(kept()).toEqual(['«Zweite» ist noch nicht gespeichert.'])
  })

  it('lässt den Eintrag stehen, wenn er schon im Feld ist', async () => {
    const tab = fakeTab('calendar')
    await start(tab, { tasksTab: {} })
    await openNew('task')
    await type('title', 'Erste')

    await tab.bringBack()

    expect(field('title')?.value).toBe('Erste')
    expect(kept()).toEqual([])
  })

  it('sagt, was gerade gespeichert wird, und nennt es danach nicht mehr', async () => {
    const tab = fakeTab('calendar')
    await start(tab, { tasksTab: {} })
    await openNew('task')
    await type('title', 'Erste')
    expect(isSaving(tab)).toEqual([false])

    const letThrough = app.source.holdWrites()
    await app.click(SAVE)
    expect(isSaving(tab)).toEqual([true])
    letThrough()
    await app.settled()

    expect(lastTold(tab)).toEqual([])
  })

  it('nennt den Eintrag wieder als angefangen, wenn das Speichern scheitert', async () => {
    const tab = fakeTab('calendar')
    await start(tab, { tasksTab: {} })
    await openNew('task')
    await type('title', 'Erste')

    app.source.failNextWrite('Server nicht erreichbar')
    await app.click(SAVE)

    expect(tab.told.some(([entry]) => entry?.isSaving)).toBe(true)
    expect(lastTold(tab)).toEqual(['«Erste» ist noch nicht gespeichert.'])
    expect(isSaving(tab)).toEqual([false])
  })

  it('nennt den Eintrag weiter als angefangen, wenn das Löschen scheitert', async () => {
    const tab = fakeTab('tasks')
    await start(tab)
    release(press(app.$('[data-item="sitzung"]') as HTMLElement))
    await app.settled()
    await type('title', 'Sitzung, neu')

    app.source.failNextWrite('Server nicht erreichbar')
    await app.click('.panel [data-act="delete"]')

    expect(app.source.callsOf('deleteItem')).toHaveLength(1)
    expect(lastTold(tab)).toEqual(['«Sitzung, neu» ist noch nicht gespeichert.'])
    expect(tab.told.flat().some((entry) => entry.isSaving)).toBe(false)
  })

  describe('solange vor dem Speichern eine Rückfrage offen ist', () => {
    const OFFSITE = ['«Offsite» ist noch nicht gespeichert.']
    const answer = (id: string) => app.click(`.dlg [data-answer="${id}"]`)
    /** «Speichern» fragt, ob die Einladung hinausgehen soll */
    async function saveWithQuestion() {
      const tab = fakeTab('tasks')
      await start(tab)
      await openNew('event')
      await type('title', 'Offsite')
      await type('attendees', 'anna@example.org')
      await app.click(SAVE)
      expect(app.$$('.dlg')).toHaveLength(1)
      return tab
    }

    it('gilt der Eintrag als angefangen, erst danach als wird gespeichert', async () => {
      const tab = await saveWithQuestion()
      expect(lastTold(tab)).toEqual(OFFSITE)
      expect(isSaving(tab)).toEqual([false])

      const letThrough = app.source.holdWrites()
      await answer('notify')
      expect(isSaving(tab)).toEqual([true])
      letThrough()
      await app.settled()

      expect(lastTold(tab)).toEqual([])
    })

    it('bleibt er angefangen, wenn der User abbricht', async () => {
      const tab = await saveWithQuestion()

      await answer('cancel')

      expect(lastTold(tab)).toEqual(OFFSITE)
      expect(isSaving(tab)).toEqual([false])
      expect(app.source.callsOf('addItem')).toEqual([])
    })

    it('bleibt er angefangen, wenn das Speichern nach der Antwort scheitert', async () => {
      const tab = await saveWithQuestion()

      app.source.failNextWrite('Server nicht erreichbar')
      await answer('notify')

      expect(lastTold(tab)).toEqual(OFFSITE)
      expect(isSaving(tab)).toEqual([false])
    })

    it('lässt «Zurückholen» die Rückfrage stehen; gespeichert wird einmal', async () => {
      const tab = await saveWithQuestion()

      await tab.bringBack()
      expect(app.$$('.dlg')).toHaveLength(1)
      expect(field('title')?.value).toBe('Offsite')
      await answer('notify')

      expect(app.source.callsOf('addItem')).toHaveLength(1)
      expect(app.$('.dlg')).toBeNull()
      expect(app.$('.panel')).toBeNull()
      expect(lastTold(tab)).toEqual([])
    })

    it('gilt das auch für die Frage, was von der Mail gespeichert wird', async () => {
      const tab = fakeTab('tasks')
      const mail = {
        messageId: 'offerte@example.com',
        excerpt: {
          from: 'anna@example.org',
          sentMs: at(11, 9),
          subject: 'Offerte',
          text: 'Guten Tag',
          attachments: [],
        },
      }
      await start(tab, {
        calendars: [calendar(), calendar({ id: 'cloud', name: 'Wolke', type: 'caldav' })],
        items: [
          item({ id: 'sitzung', title: 'Sitzung', startMs: at(12, 9), endMs: at(12, 10), mail }),
        ],
      })
      release(press(app.$('[data-item="sitzung"]') as HTMLElement))
      await app.settled()
      const choice = app.$<HTMLSelectElement>('.panel [data-f="calendar"]')
      if (!choice) throw new Error('Keine Auswahl des Kalenders')
      choice.value = 'cloud'
      choice.dispatchEvent(new Event('change', { bubbles: true }))
      await app.settled()

      await app.click(SAVE)
      expect(app.text('.dlg h2')).toContain('Wolke')
      expect(isSaving(tab)).toEqual([false])
      const letThrough = app.source.holdWrites()
      await answer('remember')
      expect(isSaving(tab)).toEqual([true])
      letThrough()
      await app.settled()

      expect(lastTold(tab)).toEqual([])
    })
  })

  describe('wenn der Eintrag zurückgeholt wird, während er gespeichert wird', () => {
    const titled = (title: string) => app.source.items.filter((entry) => entry.title === title)
    /** Speichert «Erste», legt sie beiseite und holt sie zurück; liefert, was das Speichern freigibt */
    async function bringBackWhileSaving(): Promise<() => void> {
      const tab = fakeTab('calendar')
      await start(tab, { tasksTab: {} })
      await openNew('task')
      await type('title', 'Erste')
      const letThrough = app.source.holdWrites()
      await app.click(SAVE)
      await openNew('task')
      expect(field('title')?.value).toBe('')
      await tab.bringBack()
      expect(field('title')?.value).toBe('Erste')
      return letThrough
    }

    it('ist er danach einmal gespeichert, auch nach nochmaligem Speichern', async () => {
      const letThrough = await bringBackWhileSaving()
      field('title')?.focus()
      await userEvent.keyboard('{Control>}{Enter}{/Control}')

      letThrough()
      await app.settled()

      expect(titled('Erste')).toHaveLength(1)
      expect(app.source.callsOf('addItem')).toHaveLength(1)
      expect(app.$('.panel')).toBeNull()
      expect(kept()).toEqual([])
    })

    it('bleibt, was der User weiterschreibt, und ändert den gespeicherten Eintrag', async () => {
      const letThrough = await bringBackWhileSaving()
      await type('title', 'Erste, ergänzt')

      letThrough()
      await app.settled()
      expect(field('title')?.value).toBe('Erste, ergänzt')
      await app.click(SAVE)

      expect(titled('Erste, ergänzt')).toHaveLength(1)
      expect(titled('Erste')).toEqual([])
      expect(app.source.callsOf('addItem')).toHaveLength(1)
    })
  })
})
