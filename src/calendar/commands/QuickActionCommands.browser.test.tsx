// Die Quick Actions von Linus-Mail im Befehlsmenü: im kleinen Fenster bei der Mail und im
// Kalender-Tab. Verschoben wird in Linus-Mail; hier zählt, was gezeigt und was verlangt wird.
import { afterEach, describe, expect, it } from 'vitest'
import { hoverOver, mouseAway } from '../../../tests/support/pointer'
import { type AppOptions, type RenderedApp, renderApp } from '../../../tests/support/render-app'
import type { QuickActionMenu } from '../../linus-common/quick-action-commands'

let app: RenderedApp
afterEach(() => app?.unmount())

const MENU: QuickActionMenu = {
  windowId: 7,
  selection: 'abc123',
  actions: [
    { id: 'a', name: 'Rechnungen', color: '#1a7f37', detail: 'Büro' },
    { id: 'b', name: 'Offerten', color: '#6f42c1', detail: 'Büro' },
    {
      id: 'c',
      name: 'Belege',
      color: '#cf222e',
      detail: 'Zielordner fehlt',
      hint: '«Belege» geht nicht: Den Zielordner gibt es nicht mehr.',
      blocked: true,
    },
  ],
}
const siblingCommands = {
  'mail-addin@lod911': { commands: [{ id: 'new-mail', title: 'Neue Mail im Linus-Editor' }] },
}

const lines = () => app.$$('.pal [role="option"]')
const labelOf = (line: Element) =>
  line.querySelector('.qn')?.textContent ?? line.firstChild?.textContent
const labels = () => lines().map(labelOf)
const line = (label: string): HTMLElement => {
  const found = lines().find((each) => labelOf(each) === label)
  if (!found) throw new Error(`Keine Zeile «${label}»: ${labels().join(', ')}`)
  return found
}
const chosen = () => {
  const found = app.$('.pal [aria-selected="true"]')
  return found && labelOf(found)
}
async function key(name: string): Promise<void> {
  const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true })
  ;(document.activeElement ?? document.body).dispatchEvent(event)
  await app.settled()
}
const background = (row: Element) => getComputedStyle(row).backgroundColor
async function hover(row: Element): Promise<void> {
  await hoverOver(row)
  await app.settled()
}
/** Bis die kurze Sperre vorbei ist, die auf nachkommende Zeilen folgt */
const afterArrival = () => new Promise((resolve) => setTimeout(resolve, 600))
async function search(text: string): Promise<void> {
  const input = app.$<HTMLInputElement>('.pal input')
  if (!input) throw new Error('Kein Suchfeld')
  input.value = text
  input.dispatchEvent(new InputEvent('input', { bubbles: true }))
  await app.settled()
}
const inWindow = (more: AppOptions = {}) =>
  renderApp({
    width: 580,
    height: 440,
    commandsFor: { source: null, mailCount: 3 },
    quickActions: { menu: async () => MENU },
    siblingCommands,
    ...more,
  })

/** Das Menü, bevor Linus-Mail antwortet; «Offerten» lief zuletzt. Ergibt, was die Antwort bringt. */
async function inWindowBefore(): Promise<() => Promise<void>> {
  let answer: (menu: QuickActionMenu) => void = () => {}
  app = await inWindow({
    quickActions: {
      menu: () =>
        new Promise((resolve) => {
          answer = resolve
        }),
    },
    siblingCommands: {
      'mail-addin@lod911': {
        commands: [
          ...siblingCommands['mail-addin@lod911'].commands,
          { id: 'offers', title: 'Zu den Offerten' },
        ],
      },
    },
    recentCommands: ['sibling-editor-quick-action-b'],
  })
  return async () => {
    answer(MENU)
    await app.settled()
  }
}

describe('Quick Actions im Befehlsmenü', () => {
  it('stehen in der Gruppe des Linus-Editors, mit Ordnersymbol und Konto', async () => {
    app = await inWindow()

    const all = labels()
    expect(all.slice(-4)).toEqual([
      'Neue Mail im Linus-Editor',
      'Quick Action: Belege',
      'Quick Action: Offerten',
      'Quick Action: Rechnungen',
    ])
    expect(app.$$('.pal .grp').map((each) => each.textContent)).toEqual([
      'Linus-Kalender',
      'Linus-Editor',
    ])
    const free = line('Quick Action: Offerten')
    expect(free.querySelector('span:last-child')?.textContent).toBe('Büro')
    expect(free.getAttribute('aria-disabled')).toBeNull()
    const icon = free.querySelector('svg.qicon')
    expect(icon && getComputedStyle(icon).color).toBe('rgb(111, 66, 193)')
  })

  it('nennen über der Liste die Zahl der markierten Mails', async () => {
    app = await inWindow()
    expect(app.text('.pal .cx')).toBe('3 Mails markiert')
  })

  it('verlangen genau das, was beim Öffnen markiert war; dann schliesst das Fenster', async () => {
    app = await inWindow()

    line('Quick Action: Offerten').click()
    await app.settled()

    expect(app.quickActionRuns).toEqual([{ id: 'b', windowId: 7, selection: 'abc123' }])
    expect(app.win.closed).toBe(1)
  })

  it('laufen auch bei einem zweiten Enter nur einmal', async () => {
    app = await inWindow({
      quickActions: { menu: async () => MENU, run: () => new Promise(() => {}) },
    })
    await search('offerten')
    expect(chosen()).toBe('Quick Action: Offerten')

    await key('Enter')
    await key('Enter')

    expect(app.quickActionRuns).toHaveLength(1)
  })

  it('laufen mit Enter nicht, solange keine Zeile gewählt ist', async () => {
    app = await inWindow({ recentCommands: ['sibling-editor-quick-action-b'] })
    expect(labels()[0]).toBe('Quick Action: Offerten')
    expect(chosen()).toBeNull()

    await key('Enter')

    expect(app.quickActionRuns).toEqual([])
    expect(app.win.closed).toBe(0)
  })

  it('laufen nach dem Tippen mit Enter, wenn sie zuoberst stehen, auch mit der Maus über einer anderen', async () => {
    app = await inWindow()
    await afterArrival()
    await search('quick')

    await hover(line('Quick Action: Rechnungen'))
    expect(chosen()).toBe('Quick Action: Offerten')
    await key('Enter')

    expect(app.quickActionRuns).toEqual([{ id: 'b', windowId: 7, selection: 'abc123' }])
    await mouseAway()
  })

  it('laufen mit Enter nicht, wenn nur die Maus über ihnen steht; hervorgehoben sind sie trotzdem', async () => {
    app = await inWindow()
    await afterArrival()
    const row = line('Quick Action: Offerten')

    await hover(row)

    expect(chosen()).toBeNull()
    expect(app.$('.pal input')?.getAttribute('aria-activedescendant')).toBeNull()
    expect(background(row)).not.toBe(background(line('Quick Action: Rechnungen')))
    await key('Enter')
    expect(app.quickActionRuns).toEqual([])
    expect(app.win.closed).toBe(0)
    await mouseAway()
  })

  it('bleibt die mit den Pfeiltasten gewählte gewählt und erkennbar, wenn die Maus sich bewegt', async () => {
    app = await inWindow()
    await afterArrival()
    await search('quick')
    await key('ArrowDown')
    expect(chosen()).toBe('Quick Action: Rechnungen')

    await hover(line('Quick Action: Offerten'))

    expect(chosen()).toBe('Quick Action: Rechnungen')
    const [picked, hovered, plain] = ['Rechnungen', 'Offerten', 'Belege'].map((name) =>
      background(line(`Quick Action: ${name}`)),
    )
    expect(new Set([picked, hovered, plain]).size).toBe(3)
    await key('Enter')
    expect(app.quickActionRuns).toEqual([{ id: 'a', windowId: 7, selection: 'abc123' }])
    await mouseAway()
  })

  it('beginnen die Pfeiltasten ohne Suchwort bei der ersten und der letzten ausführbaren Zeile, wo auch immer die Maus steht', async () => {
    app = await inWindow()
    await afterArrival()
    await hover(line('Quick Action: Rechnungen'))
    await key('ArrowDown')
    expect(chosen()).toBe(labels()[0])

    await search('quick')
    await search('')
    expect(chosen()).toBeNull()
    await hover(line('Quick Action: Offerten'))
    await key('ArrowUp')
    expect(chosen()).toBe('Quick Action: Rechnungen')
    await mouseAway()
  })

  it('sagen, warum Linus-Mail ablehnt; das Fenster bleibt offen', async () => {
    const message = '«Offerten» geht nicht: Es sind inzwischen andere Mails markiert.'
    app = await inWindow({
      quickActions: { menu: async () => MENU, run: async () => ({ ok: false, message }) },
    })

    line('Quick Action: Offerten').click()
    await app.settled()

    expect(app.text('.failed .emp')).toBe(message)
    expect(app.win.closed).toBe(0)
  })

  it('sind gesperrt grau, nennen den Grund und lassen sich nicht ausführen', async () => {
    app = await inWindow()
    const blocked = line('Quick Action: Belege')
    expect(blocked.getAttribute('aria-disabled')).toBe('true')
    expect(blocked.querySelector('span:last-child')?.textContent).toBe('Zielordner fehlt')
    expect(blocked.title).toBe('«Belege» geht nicht: Den Zielordner gibt es nicht mehr.')
    const colorOf = (label: string) => {
      const name = line(label).querySelector('.qn')
      return name && getComputedStyle(name).color
    }
    expect(colorOf('Quick Action: Belege')).not.toBe(colorOf('Quick Action: Offerten'))

    blocked.click()
    await app.settled()
    await search('belege')
    expect(labels()).toEqual(['Quick Action: Belege'])
    expect(chosen()).toBeNull()
    await key('Enter')
    await key('ArrowDown')
    expect(chosen()).toBe('Quick Action: Belege')
    await key('Enter')

    expect(app.quickActionRuns).toEqual([])
    expect(app.recentCommands).toEqual([])
    expect(app.$('.pal')).not.toBeNull()
  })

  it('stehen beim Suchen gesperrt zuletzt', async () => {
    app = await inWindow()
    await search('quick')
    expect(labels()).toEqual([
      'Quick Action: Offerten',
      'Quick Action: Rechnungen',
      'Quick Action: Belege',
    ])
    expect(chosen()).toBe('Quick Action: Offerten')
    await key('ArrowDown')
    expect(chosen()).toBe('Quick Action: Rechnungen')
  })

  it('gelten als zuletzt verwendet; eine gelöschte verschwindet', async () => {
    const offered = 'sibling-editor-quick-action-b'
    app = await inWindow({ recentCommands: ['sibling-editor-quick-action-weg', offered] })
    expect(labels()[0]).toBe('Quick Action: Offerten')

    line('Quick Action: Rechnungen').click()
    await app.settled()
    expect(app.recentCommands[0]).toBe('sibling-editor-quick-action-a')
  })

  it('nach dem Leeren des Suchfelds ist nichts gewählt; der Pfeil nach unten überspringt Gesperrte', async () => {
    app = await inWindow({
      recentCommands: ['sibling-editor-quick-action-c', 'sibling-editor-quick-action-b'],
    })
    expect(labels()[0]).toBe('Quick Action: Belege')
    await search('e')
    await key('ArrowDown')
    expect(chosen()).not.toBeNull()

    await search('')

    expect(chosen()).toBeNull()
    await key('ArrowDown')
    expect(chosen()).toBe('Quick Action: Offerten')
  })

  it('kommen sie spät, ist das Menü schon da und weiterhin keine Zeile gewählt', async () => {
    const arrive = await inWindowBefore()
    expect(labels()).toContain('Neue Mail im Linus-Editor')
    expect(chosen()).toBeNull()

    await arrive()

    expect(labels()[0]).toBe('Quick Action: Offerten')
    expect(chosen()).toBeNull()
    await key('Enter')
    expect(app.quickActionRuns).toEqual([])
    expect(app.win.closed).toBe(0)
  })

  it('kommen sie spät, bleibt die mit den Pfeiltasten gewählte Zeile gewählt', async () => {
    const arrive = await inWindowBefore()
    await key('ArrowDown')
    const before = chosen()
    expect(before).toBe(labels()[0])

    await arrive()

    // Gemerkt ist der Befehl, nicht die Stelle: Sonst verschöbe Enter jetzt Mails
    expect(labels()[0]).toBe('Quick Action: Offerten')
    expect(chosen()).toBe(before)
    await key('Enter')
    expect(app.quickActionRuns).toEqual([])
  })

  it('kommen sie erst nach dem Tippen, bleibt der eben noch oberste Treffer gewählt', async () => {
    const arrive = await inWindowBefore()
    await search('offerten')
    expect(chosen()).toBe('Zu den Offerten')

    await arrive()

    expect(labels()[0]).toBe('Quick Action: Offerten')
    expect(chosen()).toBe('Zu den Offerten')
    await key('Enter')
    expect(app.quickActionRuns).toEqual([])
    expect(app.siblingRuns).toEqual([['mail-addin@lod911', 'offers']])
  })

  it('kommen sie erst nach dem Tippen, wählt der nächste Buchstabe wieder die oberste', async () => {
    const arrive = await inWindowBefore()
    await search('offerte')
    await arrive()
    expect(chosen()).toBe('Zu den Offerten')

    await search('offerten')

    expect(chosen()).toBe('Quick Action: Offerten')
  })

  it('kommen sie erst nach dem Tippen und gab es bis dahin keinen Treffer, ist die oberste gewählt', async () => {
    const arrive = await inWindowBefore()
    await search('quick')
    expect(labels()).toEqual([])
    await key('Enter')
    expect(app.win.closed).toBe(0)

    await arrive()

    expect(chosen()).toBe('Quick Action: Offerten')
    await key('Enter')
    expect(app.quickActionRuns).toEqual([{ id: 'b', windowId: 7, selection: 'abc123' }])
  })

  it('schieben sie sich unter die Maus, gilt ein Klick erst einen Augenblick später', async () => {
    const arrive = await inWindowBefore()
    const { left, top, height } = lines()[0]?.getBoundingClientRect() ?? new DOMRect()
    const underMouse = () => {
      const found = document.elementFromPoint(left + 20, top + height / 2)?.closest('.opt')
      if (!found) throw new Error('Keine Zeile unter der Maus')
      return found
    }
    const click = async () => {
      for (const type of ['pointermove', 'pointerdown', 'pointerup', 'click']) {
        underMouse().dispatchEvent(new PointerEvent(type, { bubbles: true, detail: 1 }))
      }
      await app.settled()
    }
    await arrive()
    expect(labelOf(underMouse())).toBe('Quick Action: Offerten')
    await click()

    expect(app.quickActionRuns).toEqual([])
    expect(chosen()).toBeNull()

    await new Promise((resolve) => setTimeout(resolve, 600))
    await click()
    expect(app.quickActionRuns).toHaveLength(1)
  })

  it('fehlen, wenn Linus-Mail keine nennt; alles andere steht da', async () => {
    app = await inWindow({ quickActions: { menu: async () => null } })
    expect(labels().filter((label) => label?.startsWith('Quick Action'))).toEqual([])
    expect(labels()).toContain('Neue Mail im Linus-Editor')
  })

  it('lange Namen und Gründe bleiben in ihrer Zeile', async () => {
    const [first] = MENU.actions
    const name = 'Sehr langer Name mit 30 Zeichen'.slice(0, 30)
    const detail = 'Nur für Mails aus einem Konto mit einem ausgesprochen langen Namen'
    app = await inWindow({
      quickActions: {
        menu: async () => ({
          ...MENU,
          actions: first ? [{ ...first, name, detail, blocked: true }] : [],
        }),
      },
    })
    const row = line(`Quick Action: ${name}`)
    const other = line('Neue Mail im Linus-Editor')
    expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth)
    expect(Math.abs(row.offsetHeight - other.offsetHeight)).toBeLessThanOrEqual(2)
    const label = row.querySelector<HTMLElement>('.qn')
    expect(label?.scrollWidth).toBeLessThanOrEqual(label?.clientWidth ?? 0)
  })
})

describe('Quick Actions im Befehlsmenü des Kalender-Tabs', () => {
  it('melden eine Ablehnung unten im Tab', async () => {
    const message = '«Offerten» geht nicht: Es sind inzwischen andere Mails markiert.'
    app = await renderApp({
      quickActions: { menu: async () => MENU, run: async () => ({ ok: false, message }) },
    })
    await app.command({ kind: 'open' })

    line('Quick Action: Offerten').click()
    await app.settled()

    expect(app.quickActionRuns).toHaveLength(1)
    expect(app.text('.toast.bad .msg')).toBe(message)
  })
})
