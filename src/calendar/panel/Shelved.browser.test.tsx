// «Zurückholen» (E39, E40): Ein angefangener Eintrag geht nicht verloren, wenn ein anderer aufgeht.
import { afterEach, describe, expect, it } from 'vitest'
import { userEvent } from 'vitest/browser'
import { calendar, item } from '../../../tests/support/items'
import { press, release } from '../../../tests/support/pointer'
import { type AppOptions, at, type RenderedApp, renderApp } from '../../../tests/support/render-app'

let app: RenderedApp
afterEach(() => app?.unmount())

const element = <T extends HTMLElement = HTMLElement>(selector: string): T => {
  const found = app.$<T>(selector)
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
  await app.settled()
}
/** Schreibt in die Beschreibung; der Editor wird beim ersten Mal nachgeladen */
async function write(text: string): Promise<void> {
  await until(() => app.$('.panel .desc .dtb') !== null)
  field('description').focus()
  await userEvent.keyboard(text)
  await app.settled()
}
async function until(isTrue: () => boolean): Promise<void> {
  for (let round = 0; round < 100 && !isTrue(); round += 1) {
    await new Promise<void>((resolve) => setTimeout(resolve, 20))
  }
  await app.settled()
}
async function open(id: string): Promise<void> {
  release(press(element(`[data-item="${id}"]`)))
  await app.settled()
}
const openNew = (kind: 'event' | 'task') => app.click(`.tb [data-act="new-${kind}"]`)
const act = (name: string) => app.click(`.panel [data-act="${name}"]`)
/** Die bleibenden Meldungen, die neueste zuerst */
const kept = () => app.$$('.toast.kept .msg').map((message) => message.textContent)
async function onKept(text: string, button: string): Promise<void> {
  const toast = app.$$('.toast.kept').find((entry) => entry.textContent?.includes(text))
  const target = toast?.querySelector<HTMLElement>(button)
  if (!target) throw new Error(`Keine bleibende Meldung mit «${text}»`)
  target.click()
  await app.settled()
}
const bringBack = (text: string) => onKept(text, '[data-act="more"]')

const meeting = () =>
  item({ id: 'sitzung', title: 'Sitzung', startMs: at(12, 9), endMs: at(12, 10), location: 'A1' })
const client = () =>
  item({ id: 'kunde', title: 'Kundentermin', startMs: at(13, 10), endMs: at(13, 11) })
const start = async (options: AppOptions = {}) => {
  app = await renderApp({ items: [meeting(), client()], ...options })
}

describe('Ein angefangener Eintrag bleibt erhalten (E39)', () => {
  it('öffnet den anderen Eintrag sofort und holt den neuen mit allen Eingaben zurück', async () => {
    await start({ calendars: [calendar(), calendar({ id: 'home', name: 'Privat' })] })
    await openNew('event')
    await type('title', 'Offerte besprechen')
    await type('location', 'Saal 2')
    const allDay = field('allDay')
    allDay.click()
    await app.settled()
    await type('startTime', '14:30')
    const startTime = field('startTime').value

    await open('sitzung')

    expect(title()).toBe('Sitzung')
    expect(kept()).toEqual(['«Offerte besprechen» ist noch nicht gespeichert.'])
    expect(app.text('.toast.kept [data-act="more"]')).toBe('Zurückholen')

    await bringBack('Offerte')

    expect(title()).toBe('Offerte besprechen')
    expect(field('location').value).toBe('Saal 2')
    expect(field('allDay').checked).toBe(false)
    expect(field('startTime').value).toBe(startTime)
    expect(document.activeElement).toBe(field('title'))
    expect(kept()).toEqual([])
    await act('save')
    expect(app.source.items.map((entry) => entry.title)).toContain('Offerte besprechen')
  })

  it('zeigt die Meldung in der eingestellten Farbe, eine Änderung wirkt sofort (E41)', async () => {
    const background = () => getComputedStyle(element('.toast.kept')).backgroundColor
    await start({ settings: { keptToastColor: '#1a2b3c' } })
    await openNew('event')
    await type('title', 'Offerte besprechen')
    await open('sitzung')
    expect(background()).toBe('rgb(26, 43, 60)')

    await app.click('.tb [data-act="settings"]')
    const color = element<HTMLInputElement>('.setd input[data-k="keptToastColor"]')
    color.value = '#ffe08a'
    color.dispatchEvent(new Event('input', { bubbles: true }))
    await app.settled()

    expect(background()).toBe('rgb(255, 224, 138)')
  })

  it('holt auch einen geänderten bestehenden Eintrag zurück und speichert ihn richtig', async () => {
    await start()
    await open('sitzung')
    await type('location', 'Saal 2')

    await open('kunde')
    expect(title()).toBe('Kundentermin')
    expect(field('location').value).toBe('')
    expect(kept()).toEqual(['«Sitzung» ist noch nicht gespeichert.'])

    await bringBack('Sitzung')
    expect(field('location').value).toBe('Saal 2')
    await act('save')

    expect(app.source.items.find(({ id }) => id === 'sitzung')?.location).toBe('Saal 2')
    expect(app.source.items.find(({ id }) => id === 'kunde')?.location).toBe('')
    expect(kept()).toEqual([])
  })

  it('zeigt keine Meldung, wenn nichts eingegeben oder geändert ist', async () => {
    await start()
    await openNew('event')
    await open('sitzung')
    await open('kunde')
    await openNew('task')
    await openNew('event')

    expect(app.$('.toast')).toBeNull()
  })

  it('gilt auch für «Neuer Termin» und «Neue Aufgabe»: Das Feld ist dann leer', async () => {
    await start()
    await openNew('event')
    await type('title', 'Erster')
    await openNew('event')
    expect(title()).toBe('')
    await type('title', 'Zweiter')
    await openNew('task')

    expect(title()).toBe('')
    expect(kept()).toEqual([
      '«Zweiter» ist noch nicht gespeichert.',
      '«Erster» ist noch nicht gespeichert.',
    ])
  })

  it('gilt auch für den Rechtsklick auf eine freie Stelle', async () => {
    await start()
    await open('sitzung')
    await type('title', 'Sitzung neu')

    const day = element('.tgc[data-date="2027-01-14"]')
    const box = day.getBoundingClientRect()
    day.dispatchEvent(
      new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        clientX: box.left + box.width / 2,
        clientY: box.top + 200,
      }),
    )
    await app.settled()
    app.$('.ctx [role="menuitem"]')?.click()
    await app.settled()

    expect(title()).toBe('')
    expect(kept()).toEqual(['«Sitzung neu» ist noch nicht gespeichert.'])
  })

  it('nennt einen Eintrag ohne Titel nach seiner Art', async () => {
    await start()
    await openNew('event')
    await type('location', 'Saal 2')
    await openNew('task')
    await write('Belege sammeln')
    await open('sitzung')

    expect(kept()).toEqual([
      'Neue Aufgabe ist noch nicht gespeichert.',
      'Neuer Termin ist noch nicht gespeichert.',
    ])
  })

  it('nennt einen bestehenden Eintrag mit geleertem Titel bei seinem bisherigen', async () => {
    await start()
    await open('sitzung')
    await type('title', '')
    await open('kunde')

    expect(kept()).toEqual(['«Sitzung» ist noch nicht gespeichert.'])
  })
})

describe('Mehrere beiseitegelegte Einträge', () => {
  it('holt jeden einzeln zurück; der gerade angefangene bekommt dafür die Meldung', async () => {
    await start()
    await openNew('event')
    await type('title', 'Erster')
    await openNew('event')
    await type('title', 'Zweiter')
    await openNew('event')
    await type('title', 'Dritter')

    await bringBack('Erster')

    expect(title()).toBe('Erster')
    expect(kept()).toEqual([
      '«Dritter» ist noch nicht gespeichert.',
      '«Zweiter» ist noch nicht gespeichert.',
    ])
    await bringBack('Zweiter')
    await bringBack('Dritter')
    expect(title()).toBe('Dritter')
    expect(kept()).toEqual([
      '«Zweiter» ist noch nicht gespeichert.',
      '«Erster» ist noch nicht gespeichert.',
    ])
  })

  it('verwirft einen Eintrag mit × an seiner Meldung, die anderen bleiben', async () => {
    await start()
    await open('sitzung')
    await type('location', 'Saal 2')
    await openNew('event')
    await type('title', 'Zweiter')
    await open('kunde')

    await onKept('Sitzung', 'button.x')

    expect(kept()).toEqual(['«Zweiter» ist noch nicht gespeichert.'])
    await open('sitzung')
    expect(field('location').value).toBe('A1')
  })
})

describe('Derselbe Eintrag nochmals geöffnet', () => {
  it('zeigt die beiseitegelegte Fassung mit ihren Eingaben, nie eine zweite', async () => {
    await start()
    await open('sitzung')
    await type('location', 'Saal 2')
    await open('kunde')

    await open('sitzung')

    expect(field('location').value).toBe('Saal 2')
    expect(kept()).toEqual([])
  })

  it('behält die Eingaben, wenn der offene Eintrag nochmals geöffnet wird', async () => {
    await start()
    await open('sitzung')
    await type('location', 'Saal 2')

    await open('sitzung')

    expect(field('location').value).toBe('Saal 2')
    expect(kept()).toEqual([])
  })
})

describe('Ohne Meldung verworfen wie bisher', () => {
  it('mit «Abbrechen», Esc und × des Felds', async () => {
    await start()
    for (const close of [
      () => act('cancel'),
      () => userEvent.keyboard('{Escape}'),
      () => act('close'),
    ]) {
      await openNew('event')
      await type('title', 'Verworfen')
      await close()
      await app.settled()
      expect(app.$('.panel')).toBeNull()
      expect(app.$('.toast')).toBeNull()
    }
  })

  it('nach dem Speichern bleibt keine Meldung zurück', async () => {
    await start()
    await open('sitzung')
    await type('location', 'Saal 2')
    await act('save')
    await open('sitzung')

    expect(field('location').value).toBe('Saal 2')
    expect(kept()).toEqual([])
  })
})
