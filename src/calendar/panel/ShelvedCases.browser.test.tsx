// Grenzfälle von «Zurückholen» (E39, E40): Beschreibung, laufendes Speichern, Änderungen von
// anderswo, Linus-Aufgaben, «Zeit finden», Mail und der Platz der Meldung.
import { render } from 'preact'
import { afterEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { installFakeMessenger } from '../../../tests/support/fake-messenger'
import { fakeSource } from '../../../tests/support/fake-source'
import { item } from '../../../tests/support/items'
import { centerOf, dragTo, press, release } from '../../../tests/support/pointer'
import { type AppOptions, at, type RenderedApp, renderApp } from '../../../tests/support/render-app'
import type { Item } from '../../core/calendar/types'
import { newDraft } from '../../core/panel/draft'
import { DEFAULT_SETTINGS } from '../../core/settings/settings'
import { CalendarStore } from '../../core/store/calendar-store'
import { ActionsProvider } from '../actions'
import { AppContext, type AppServices } from '../app-context'
import { type PanelApi, PanelProvider, useDraftContext, usePanel } from './panel-context'

let app: RenderedApp | undefined
afterEach(() => {
  app?.unmount()
  app = undefined
})

const running = (): RenderedApp => {
  if (!app) throw new Error('Nichts gestartet')
  return app
}
const element = <T extends HTMLElement = HTMLElement>(selector: string): T => {
  const found = running().$<T>(selector)
  if (!found) throw new Error(`Nicht gefunden: ${selector}`)
  return found
}
const field = (name: string) => element<HTMLInputElement>(`.panel [data-f="${name}"]`)
const title = () => field('title').value
async function type(name: string, value: string): Promise<void> {
  const input = field(name)
  input.focus()
  input.value = value
  input.dispatchEvent(new InputEvent('input', { bubbles: true }))
  await running().settled()
}
/** Die Beschreibung; der Editor wird beim ersten Mal nachgeladen */
async function description(): Promise<HTMLElement> {
  for (let round = 0; round < 100 && !running().$('.panel .desc .dtb'); round += 1) {
    await new Promise<void>((resolve) => setTimeout(resolve, 20))
  }
  await running().settled()
  return field('description')
}
async function write(text: string): Promise<void> {
  ;(await description()).focus()
  await userEvent.keyboard(text)
  await running().settled()
}
async function open(id: string): Promise<void> {
  release(press(element(`[data-item="${id}"]`)))
  await running().settled()
}
const openNew = (kind: 'event' | 'task') => running().click(`.tb [data-act="new-${kind}"]`)
const act = (name: string) => running().click(`.panel [data-act="${name}"]`)
const messages = () =>
  running()
    .$$('.toast .msg')
    .map((message) => message.textContent)
const kept = () =>
  running()
    .$$('.toast.kept .msg')
    .map((message) => message.textContent)
const bringBack = () => running().click('.toast.kept [data-act="more"]')
const stored = (id: string) => running().source.items.find((entry) => entry.id === id)

const meeting = (fields: Partial<Item> = {}) =>
  item({
    id: 'sitzung',
    title: 'Sitzung',
    startMs: at(12, 9),
    endMs: at(12, 10),
    location: 'A1',
    ...fields,
  })
const client = () =>
  item({ id: 'kunde', title: 'Kundentermin', startMs: at(13, 10), endMs: at(13, 11) })
async function start(options: AppOptions = {}): Promise<void> {
  app = await renderApp({ items: [meeting(), client()], ...options })
}

describe('Die Beschreibung beim Zurückholen', () => {
  it('zeigt und speichert den geschriebenen Text eines neuen Eintrags', async () => {
    await start()
    await openNew('event')
    await type('title', 'Offerte')
    await write('Belege sammeln')
    await open('sitzung')
    expect((await description()).textContent).toBe('')

    await bringBack()

    expect((await description()).textContent).toBe('Belege sammeln')
    await act('save')
    const saved = running().source.items.find((entry) => entry.title === 'Offerte')
    expect(saved?.descriptionText).toBe('Belege sammeln')
  })

  it('zeigt die geänderte Fassung eines bestehenden Eintrags, mit ihrer Formatierung', async () => {
    const descriptionHtml = '<p>Mit <b>Plan</b></p>'
    await start({ items: [meeting({ descriptionHtml, descriptionText: 'Mit Plan' }), client()] })
    await open('sitzung')
    await write('Neu: ')
    const written = (await description()).innerHTML
    expect(written).toContain('Neu: ')
    await open('kunde')

    await bringBack()

    expect((await description()).innerHTML).toBe(written)
    await act('save')
    // Formatiertes schickt das Feld als HTML
    expect(stored('sitzung')?.descriptionHtml).toBe(written)
  })

  it('nimmt sie beim Duplizieren ins Duplikat mit', async () => {
    await start({ items: [meeting({ descriptionText: 'Mit Plan' }), client()] })
    await open('sitzung')
    await description()

    await act('duplicate')

    expect((await description()).textContent).toBe('Mit Plan')
    expect(kept()).toEqual([])
  })
})

describe('Was zum Feld gehört, wechselt mit', () => {
  it('zeigt den Fehler des einen Eintrags nicht beim nächsten', async () => {
    await start()
    await openNew('event')
    await type('location', 'Saal 2')
    await act('save')
    expect(element('.panel').textContent).toContain('Bitte einen Titel')

    await openNew('event')

    expect(element('.panel').textContent).not.toContain('Bitte einen Titel')
  })

  it('macht beim Duplizieren eines geänderten Eintrags den bestehenden zurückholbar', async () => {
    await start()
    await open('sitzung')
    await type('location', 'Saal 2')

    await act('duplicate')

    expect(field('location').value).toBe('Saal 2')
    expect(kept()).toEqual(['«Sitzung» ist noch nicht gespeichert.'])
    await act('cancel')
    await bringBack()
    expect(field('location').value).toBe('Saal 2')
    await act('save')
    expect(stored('sitzung')?.location).toBe('Saal 2')
  })

  it('ändert nichts, wenn man im Kalender auf eine freie Stelle klickt (E42)', async () => {
    await start()
    await openNew('event')
    await type('title', 'Offerte')
    const day = field('start').textContent

    release(press(element('.tgc[data-date="2027-01-14"]'), { x: 20, y: 40 }))
    await running().settled()

    expect(title()).toBe('Offerte')
    expect(field('start').textContent).toBe(day)
    expect(messages()).toEqual([])
  })
})

describe('Speichern, während ein anderer Eintrag aufgeht', () => {
  it('lässt den anderen offen und nimmt die Meldung des gespeicherten weg', async () => {
    await start()
    await open('sitzung')
    await type('location', 'Saal 2')
    const letThrough = running().source.holdWrites()
    await act('save')
    await openNew('event')
    await type('title', 'Danach')

    letThrough()
    await running().settled()

    expect(stored('sitzung')?.location).toBe('Saal 2')
    expect(title()).toBe('Danach')
    expect(kept()).toEqual([])
  })

  it('behält die Meldung, wenn das Speichern scheitert', async () => {
    await start()
    await open('sitzung')
    await type('location', 'Saal 2')
    const letThrough = running().source.holdWrites()
    running().source.failNextWrite('Server nicht erreichbar')
    await act('save')
    await openNew('event')
    letThrough()
    await running().settled()

    expect(kept()).toEqual(['«Sitzung» ist noch nicht gespeichert.'])
    await bringBack()
    expect(field('location').value).toBe('Saal 2')
  })
})

describe('Beiseitegelegter Eintrag, inzwischen anderswo geändert', () => {
  /** Ändert den Eintrag wie ein Abgleich, ohne das Feld */
  async function changedElsewhere(fields: Partial<Item>): Promise<void> {
    const { source } = running()
    const changed = { ...(stored('sitzung') as Item), ...fields }
    source.items = source.items.map((entry) => (entry.id === 'sitzung' ? changed : entry))
    source.emit({ what: 'modified', item: changed })
    await running().settled()
  }

  it('übernimmt die fremde Änderung und behält die eigene', async () => {
    await start()
    await open('sitzung')
    await type('location', 'Saal 2')
    await open('kunde')
    await changedElsewhere({ title: 'Sitzung, neu', startMs: at(14, 9), endMs: at(14, 10) })

    await bringBack()

    expect(title()).toBe('Sitzung, neu')
    expect(field('start').textContent).toBe('Do. 14. Januar 2027')
    expect(field('location').value).toBe('Saal 2')
    await act('save')
    expect(stored('sitzung')).toMatchObject({
      title: 'Sitzung, neu',
      startMs: at(14, 9),
      location: 'Saal 2',
    })
  })

  it('sagt es, wenn die Beschreibung anderswo geändert wurde', async () => {
    await start()
    await open('sitzung')
    await write('Von mir')
    await open('kunde')
    await changedElsewhere({
      descriptionText: 'Von anderswo',
      descriptionHtml: '<p>Von anderswo</p>',
    })

    await bringBack()

    expect((await description()).innerHTML).toBe('<p>Von anderswo</p>')
    expect(element('.panel .desc').textContent).toContain('anderswo geändert')
  })

  it('behält die Eingaben auch, wenn der Eintrag inzwischen gelöscht ist', async () => {
    await start()
    await open('sitzung')
    await type('location', 'Saal 2')
    await open('kunde')
    const gone = stored('sitzung') as Item
    const { source } = running()
    source.items = source.items.filter((entry) => entry !== gone)
    source.emit({ what: 'deleted', item: gone })
    await running().settled()

    await bringBack()
    await act('save')

    expect(field('location').value).toBe('Saal 2')
    expect(messages().join()).toContain('nicht gefunden')
    await act('duplicate')
    await act('save')
    const saved = running().source.items.filter((entry) => entry.title === 'Sitzung')
    expect(saved.map((entry) => entry.location)).toEqual(['Saal 2'])
  })

  it('erkennt einen Eintrag wieder, der selbst gezogen wurde', async () => {
    await start()
    await open('sitzung')
    await type('location', 'Saal 2')
    await open('kunde')
    release(
      dragTo(
        element('.blk[data-item="sitzung"]'),
        centerOf(element('.tgc[data-date="2027-01-14"]')),
      ),
    )
    await running().settled()

    await bringBack()

    expect(field('start').textContent).toBe('Do. 14. Januar 2027')
    expect(field('location').value).toBe('Saal 2')
  })
})

describe('In Linus-Aufgaben', () => {
  it('bleibt eine angefangene Aufgabe bei «Neue Aufgabe» zurückholbar', async () => {
    await start({ tasksTab: {} })
    await running().click('[data-act="new-task"]')
    await type('title', 'Offerte schreiben')
    await running().click('[data-act="new-task"]')

    expect(title()).toBe('')
    expect(kept()).toEqual(['«Offerte schreiben» ist noch nicht gespeichert.'])
    await bringBack()
    expect(title()).toBe('Offerte schreiben')
  })
})

describe('Buchung aus «Zeit finden»', () => {
  const times = () =>
    running()
      .$$('.panel .lktimes li')
      .map((entry) => entry.textContent)
  async function book(): Promise<void> {
    await start({ items: [], settings: { startArea: 'findTime' } })
    for (const day of ['2027-01-13', '2027-01-14']) {
      await running().click(`.wkh .dh[data-date="${day}"]`)
    }
    await running().click('.zs [data-act="book"]')
  }

  it('gilt ohne eigene Eingabe nicht als angefangen', async () => {
    await book()
    await openNew('event')
    expect(running().$('.toast')).toBeNull()
  })

  it('kommt mit ihren Vorschlägen zurück und lässt sich buchen', async () => {
    await book()
    const proposed = times()
    expect(proposed).toHaveLength(2)
    await type('title', 'Projektstart')
    await openNew('event')
    expect(times()).toEqual([])

    await bringBack()

    expect(title()).toBe('Projektstart')
    expect(times()).toEqual(proposed)
    await act('save')
    expect(running().source.items.map((entry) => entry.title)).toEqual([
      'Projektstart',
      'Projektstart',
    ])
  })

  it('folgt der Liste der Vorschläge, die sich inzwischen geändert hat', async () => {
    await book()
    await type('title', 'Projektstart')
    await openNew('event')
    await running().click('.wkh .dh[data-date="2027-01-15"]')

    await bringBack()

    expect(times()).toHaveLength(3)
  })

  it('folgt der Liste auch, wenn inzwischen eine andere Buchung offen war', async () => {
    await book()
    await type('title', 'Projektstart')
    await running().click('.zs [data-act="book"]')
    expect(title()).toBe('')
    await running().click('.wkh .dh[data-date="2027-01-15"]')

    await bringBack()

    expect(title()).toBe('Projektstart')
    expect(times()).toHaveLength(3)
  })
})

describe('Termin aus einer Mail', () => {
  let root: HTMLElement
  let panel: PanelApi
  const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 60))
  afterEach(() => {
    render(null, root)
    root.remove()
  })
  function Grab() {
    panel = usePanel()
    const context = useDraftContext()
    openMail = () =>
      panel.openMail({
        draft: {
          ...newDraft('event', context),
          title: 'Offerte Umbau',
          location: 'Seestrasse 12',
          mail: { messageId: 'offerte-17@example.com', excerpt: null },
        } as Parameters<PanelApi['openMail']>[0]['draft'],
        finds: [],
        chosen: -1,
      })
    return null
  }
  let openMail: () => void
  async function open(): Promise<void> {
    installFakeMessenger()
    root = document.createElement('div')
    root.id = 'app'
    document.body.append(root)
    const services = {
      settings: DEFAULT_SETTINGS,
      store: new CalendarStore(fakeSource([])),
      now: () => at(12, 9),
    } as AppServices
    render(
      <AppContext.Provider value={services}>
        <ActionsProvider>
          <PanelProvider>
            <Grab />
          </PanelProvider>
        </ActionsProvider>
      </AppContext.Provider>,
      root,
    )
    await settled()
    openMail()
    await settled()
  }

  it('gilt nicht als angefangen, solange nur das Vorausgefüllte darin steht', async () => {
    await open()
    panel.openNew('event')
    await settled()
    expect(root.querySelector('.toast')).toBeNull()
  })

  it('kommt samt Mail zurück, sobald etwas geändert ist', async () => {
    await open()
    panel.update((draft) => ({ ...draft, location: 'Saal 2' }))
    await settled()
    const before = panel.state
    panel.openNew('event')
    await settled()
    expect(panel.state?.mail).toBeNull()
    expect(root.querySelector('.toast.kept .msg')?.textContent).toBe(
      '«Offerte Umbau» ist noch nicht gespeichert.',
    )

    root.querySelector<HTMLElement>('.toast.kept [data-act="more"]')?.click()
    await settled()

    expect(panel.state).toEqual(before)
    expect(panel.state?.mail?.source.messageId).toBe('offerte-17@example.com')
  })
})

describe('Platz der Meldung', () => {
  const LONG =
    'Vorbereitung der Geschäftsleitungssitzung mit allen Unterlagen und Anhängen '.repeat(3)
  const before = { width: window.innerWidth, height: window.innerHeight }
  afterEach(() => page.viewport(before.width, before.height))
  /** Die Einblendung verschiebt Feld und Meldung kurz */
  const shown = () => new Promise<void>((resolve) => setTimeout(resolve, 400))
  const boxOf = (selector: string) => element(selector).getBoundingClientRect()
  const isApart = (one: DOMRect, other: DOMRect): boolean =>
    one.right <= other.left ||
    one.left >= other.right ||
    one.bottom <= other.top ||
    one.top >= other.bottom

  it('kürzt einen langen Titel', async () => {
    await start()
    await openNew('event')
    await type('title', LONG)
    await openNew('event')

    const [text = ''] = kept()
    expect(text).toMatch(
      /^«Vorbereitung der Geschäftsleitungssitzung .*…» ist noch nicht gespeichert\.$/,
    )
    expect(text.length).toBeLessThan(100)
  })

  for (const width of [1400, 900, 600]) {
    it(`verdeckt bei ${width} px weder «Speichern» noch «Abbrechen» und bleibt im Bild`, async () => {
      await page.viewport(width, 700)
      await start({ width, height: 700 })
      for (const name of ['Erster', 'Zweiter', LONG]) {
        await openNew('event')
        await type('title', name)
      }
      await openNew('event')
      await shown()
      expect(kept()).toHaveLength(3)

      const buttons = ['save', 'cancel'].map((name) => boxOf(`.panel [data-act="${name}"]`))
      for (const toast of running().$$('.toast')) {
        const box = toast.getBoundingClientRect()
        expect(box.left).toBeGreaterThanOrEqual(0)
        expect(box.right).toBeLessThanOrEqual(window.innerWidth)
        expect(box.top).toBeGreaterThanOrEqual(0)
        expect(box.bottom).toBeLessThanOrEqual(window.innerHeight)
        expect(buttons.map((button) => isApart(box, button))).toEqual([true, true])
      }
    })
  }

  it('weicht aus, wenn das Fenster bei offenem Feld schmaler wird', async () => {
    await page.viewport(900, 700)
    await start({ width: 900, height: 700 })
    await openNew('event')
    await type('title', LONG)
    await openNew('event')
    await page.viewport(600, 700)
    running().root.style.width = '600px'
    await shown()

    expect(isApart(boxOf('.toast'), boxOf('.panel [data-act="save"]'))).toBe(true)
  })

  it('nimmt wieder die Mitte ein, sobald das Feld zu ist', async () => {
    await page.viewport(900, 700)
    await start({ width: 900, height: 700 })
    await openNew('event')
    await type('title', 'Erster')
    await openNew('event')
    await act('cancel')
    await shown()

    const { left, right, bottom } = boxOf('.toast')
    expect(Math.abs((left + right) / 2 - 450)).toBeLessThan(2)
    expect(bottom).toBeGreaterThan(660)
  })
})
