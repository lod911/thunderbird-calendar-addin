// Zwei Laschen: Was in der anderen angefangen ist, meldet diese, sobald hier ein neuer Eintrag
// aufgeht. Die Gegenseite ist eine Attrappe; das echte Gespräch prüft src/platform/other-tab.test.ts.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import { item } from '../../../tests/support/items'
import { press, release } from '../../../tests/support/pointer'
import { type AppOptions, at, type RenderedApp, renderApp } from '../../../tests/support/render-app'
import type { LinusTab } from '../../core/commands/commands'
import type { BegunEntry, Notice, TabPanel } from '../../core/panel/other-tab'

let app: RenderedApp
afterEach(() => app?.unmount())

/** Die andere Lasche: `begun` ist dort angefangen */
function fakeTab(tab: LinusTab, begun: BegunEntry[] = []) {
  const wanted: Notice[] = []
  /** Was diese Seite von sich gemeldet hat, als Titel */
  const told: string[][] = []
  let panel: TabPanel | null = null
  const hear = (isAnswer: boolean) =>
    panel?.heard({ page: 'drüben', tab, begun: fake.begun }, isAnswer)
  const fake = {
    begun,
    wanted,
    told,
    services: {
      connect: (connected: TabPanel) => {
        panel = connected
        return () => {
          panel = null
        }
      },
      changed: () => void told.push(panel?.begun().map((entry) => entry.text) ?? []),
      ask: () => void setTimeout(() => hear(true)),
      bringBack: (notice: Notice) => void wanted.push(notice),
    },
    /** Drüben ändert sich, was angefangen ist */
    change: async (next: BegunEntry[]) => {
      fake.begun = next
      hear(false)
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
const letter = { operation: 'brief', text: '«Brief» ist noch nicht gespeichert.' }
const report = { operation: 'bericht', text: '«Bericht» ist noch nicht gespeichert.' }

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
})

describe('Was diese Lasche der anderen sagt', () => {
  const lastTold = (tab: ReturnType<typeof fakeTab>) => tab.told.at(-1)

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
})
