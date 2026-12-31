// Nichts geht verloren und nichts entsteht doppelt: weiterschreiben, während gespeichert wird,
// eine zurückgeholte Buchung, deren Zeiten inzwischen besetzt sind, und «Zurückholen» selbst.
import { afterEach, describe, expect, it } from 'vitest'
import { userEvent } from 'vitest/browser'
import { item } from '../../../tests/support/items'
import { press, release } from '../../../tests/support/pointer'
import { type AppOptions, at, type RenderedApp, renderApp } from '../../../tests/support/render-app'
import type { Item } from '../../core/calendar/types'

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
async function fill(name: string, value: string, event = 'input'): Promise<void> {
  const input = field(name)
  input.focus()
  input.value = value
  input.dispatchEvent(new InputEvent(event, { bubbles: true }))
  await running().settled()
}
const texts = (selector: string) =>
  running()
    .$$(selector)
    .map((found) => found.textContent)
const act = (name: string) => running().click(`.panel [data-act="${name}"]`)
const openNew = () => running().click('.tb [data-act="new-event"]')
const bringBack = () => running().click('.toast.kept [data-act="more"]')
const kept = () => texts('.toast.kept .msg')
const items = () => running().source.items
const titled = (title: string) => items().filter((entry) => entry.title === title)
async function open(id: string): Promise<void> {
  release(press(element(`[data-item="${id}"]`)))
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
async function keyboard(text: string): Promise<void> {
  await userEvent.keyboard(text)
  await running().settled()
}

const meeting = () =>
  item({
    id: 'sitzung',
    title: 'Sitzung',
    startMs: at(12, 9),
    endMs: at(12, 10),
    location: 'A1',
  })
async function start(options: AppOptions = {}): Promise<void> {
  app = await renderApp({ items: [meeting()], ...options })
}

describe('Weiterschreiben, während gespeichert wird', () => {
  it('lässt einen neuen Eintrag offen und legt ihn beim nächsten Speichern nicht nochmals an', async () => {
    await start()
    await openNew()
    await fill('title', 'Offerte')
    const letThrough = running().source.holdWrites()
    await act('save')
    await fill('location', 'Bern')
    letThrough()
    await running().settled()

    expect(field('title').value).toBe('Offerte')
    expect(field('location').value).toBe('Bern')
    expect(titled('Offerte')).toMatchObject([{ location: '' }])
    await act('save')

    expect(titled('Offerte')).toMatchObject([{ location: 'Bern' }])
    expect(running().$('.panel')).toBeNull()
  })

  it('lässt einen bestehenden Eintrag offen, auf dem gespeicherten Stand', async () => {
    await start()
    await open('sitzung')
    await fill('location', 'A2')
    const letThrough = running().source.holdWrites()
    await act('save')
    await fill('title', 'Sitzung Bau')
    letThrough()
    await running().settled()

    expect(field('title').value).toBe('Sitzung Bau')
    expect(items()).toMatchObject([{ title: 'Sitzung', location: 'A2' }])
    await act('save')

    expect(items()).toMatchObject([{ title: 'Sitzung Bau', location: 'A2' }])
    // Nur was seither eingegeben wurde
    expect(running().source.callsOf('modifyItem').at(-1)?.[1]).toEqual({ title: 'Sitzung Bau' })
  })

  it('lässt in der Beschreibung ohne neuen Klick weiterschreiben', async () => {
    await start()
    await openNew()
    await fill('title', 'Offerte')
    ;(await description()).focus()
    await keyboard('Belege')
    const letThrough = running().source.holdWrites()
    await act('save')
    ;(await description()).focus()
    await keyboard(' sammeln')
    letThrough()
    await running().settled()
    await keyboard(' und ordnen')

    expect((await description()).textContent).toBe('Belege sammeln und ordnen')
    await act('save')
    expect(titled('Offerte')).toMatchObject([{ descriptionText: 'Belege sammeln und ordnen' }])
  })

  it('behält auch, was danach beiseitegelegt wurde', async () => {
    await start()
    await openNew()
    await fill('title', 'Offerte')
    const letThrough = running().source.holdWrites()
    await act('save')
    await fill('location', 'Bern')
    await openNew()
    letThrough()
    await running().settled()

    expect(kept()).toEqual(['«Offerte» ist noch nicht gespeichert.'])
    await bringBack()
    expect(field('location').value).toBe('Bern')
    await act('save')
    expect(titled('Offerte')).toMatchObject([{ location: 'Bern' }])
  })

  it('bleibt beim geöffneten Vorkommen, wenn für die ganze Serie gespeichert wurde', async () => {
    const occurrence = (recurrenceId: string, day: number) => ({
      ...meeting(),
      recurrenceId,
      isSeries: true,
      startMs: at(day, 9),
      endMs: at(day, 10),
    })
    await start({ items: [occurrence('r0', 5), occurrence('r1', 12)] })
    await open('sitzung')
    await fill('location', 'A2')
    const letThrough = running().source.holdWrites()
    await act('save')
    await running().click('.dlg [data-answer="all"]')
    await fill('title', 'Sitzung Bau')
    letThrough()
    await running().settled()
    await act('save')
    await running().click('.dlg [data-answer="this"]')

    const [ref, changes, options] = running().source.callsOf('modifyItem').at(-1) ?? []
    expect(ref).toMatchObject({ id: 'sitzung', recurrenceId: 'r1' })
    expect(changes).toEqual({ title: 'Sitzung Bau' })
    expect(options).toMatchObject({ scope: 'this' })
  })

  it('schreibt nur einmal, wenn man während des Speicherns nochmals speichert', async () => {
    await start()
    await openNew()
    await fill('title', 'Offerte')
    const letThrough = running().source.holdWrites()
    await act('save')
    await act('save')
    letThrough()
    await running().settled()

    expect(running().source.callsOf('addItem')).toHaveLength(1)
    expect(running().$('.panel')).toBeNull()
  })
})

describe('Eine Buchung, deren Zeiten inzwischen besetzt sind', () => {
  const times = () => texts('.panel .lktimes li')
  const taken = () => running().$('.panel [data-note="times-taken"]')?.textContent
  const saveButton = () => element<HTMLButtonElement>('.panel [data-act="save"]')
  const isStarting = (day: number) => (entry: Item) => entry.startMs === at(day, 8)
  /** Schlägt den 13. und den 14. Januar vor und öffnet das Formular zum Buchen */
  async function book(title: string): Promise<void> {
    if (running().$$('.panel .lktimes li').length === 0) {
      for (const day of ['2027-01-13', '2027-01-14']) {
        await running().click(`.wkh .dh[data-date="${day}"]`)
      }
    }
    await running().click('.zs [data-act="book"]')
    await fill('title', title)
  }
  const startFinding = () => start({ items: [], settings: { startArea: 'findTime' } })
  /** Ein Termin zur Zeit des ersten Vorschlags, wie aus einem Abgleich */
  async function occupyFirst(slot: Pick<Item, 'startMs' | 'endMs' | 'isAllDay'>): Promise<void> {
    const other = item({ id: 'fremd', title: 'Fremd', ...slot })
    items().push(other)
    running().source.emit({ what: 'added', item: other })
    await running().settled()
  }

  it('nennt sie nach dem Zurückholen und bucht nichts doppelt, auch im Bereich «Planen»', async () => {
    await startFinding()
    await book('Erste')
    const proposed = times()
    await book('Zweite')
    await act('save')
    expect(titled('Zweite')).toHaveLength(2)
    await running().click('.tb .seg [data-area="plan"]')

    await bringBack()

    expect(field('title').value).toBe('Erste')
    expect(times()).toEqual([])
    for (const time of proposed) expect(taken()).toContain(time.split(' · ')[0])
    expect(saveButton().disabled).toBe(true)
    // Auch Strg+Enter bucht nicht
    await userEvent.keyboard('{Control>}{Enter}{/Control}')
    await running().settled()
    expect(items()).toHaveLength(2)
  })

  it('nennt sie auch, wenn «Zeit finden» sichtbar ist', async () => {
    await startFinding()
    await book('Erste')
    await book('Zweite')
    await act('save')

    await bringBack()

    expect(times()).toEqual([])
    expect(taken()).toBeTruthy()
    expect(saveButton().disabled).toBe(true)
  })

  it('bucht die übrigen, wenn nur eine besetzt ist', async () => {
    await startFinding()
    await book('Erste')
    const [first, second] = times()
    await act('save')
    const [slot] = items().filter((entry) => new Date(entry.startMs ?? 0).getDate() === 13)
    if (!slot) throw new Error('Nicht gebucht')
    const { startMs, endMs, isAllDay } = slot
    app?.unmount()

    await startFinding()
    await book('Erste')
    await openNew()
    await running().click('.tb .seg [data-area="plan"]')
    await occupyFirst({ startMs, endMs, isAllDay })
    await bringBack()

    expect(times()).toEqual([second])
    expect(taken()).toContain(first?.split(' · ')[0])
    await act('save')
    expect(titled('Erste')).toHaveLength(1)
    expect(titled('Erste').some(isStarting(13))).toBe(false)
  })

  it('bucht nichts, wenn eine Zeit erst unmittelbar vor dem Buchen besetzt wird', async () => {
    await startFinding()
    await book('Erste')
    await act('save')
    const [slot] = items().filter((entry) => new Date(entry.startMs ?? 0).getDate() === 13)
    if (!slot) throw new Error('Nicht gebucht')
    const { startMs, endMs, isAllDay } = slot
    app?.unmount()

    await startFinding()
    await book('Erste')
    await fill('attendees', 'vera@example.com')
    await act('save')
    expect(running().$('.dlg')).not.toBeNull()
    await occupyFirst({ startMs, endMs, isAllDay })
    await running().click('.dlg [data-answer="notify"]')

    expect(running().source.callsOf('addItems')).toEqual([])
    expect(taken()).toBeTruthy()
    expect(times()).toHaveLength(1)
    expect(field('title').value).toBe('Erste')
  })

  it('bleibt offen als gebuchter Termin, wenn man währenddessen weiterschreibt', async () => {
    await startFinding()
    await book('Erste')
    const letThrough = running().source.holdWrites()
    await act('save')
    // Die eigenen Termine stehen schon im Kalender: Das Feld nennt sie nicht als besetzt
    expect(taken()).toBeUndefined()
    await fill('location', 'Bern')
    letThrough()
    await running().settled()

    expect(field('location').value).toBe('Bern')
    expect(times()).toEqual([])
    expect(taken()).toBeUndefined()
    expect(running().$('.panel [data-f="start"]')).not.toBeNull()
    expect(titled('Erste')).toHaveLength(2)
  })
})

describe('«Zeit finden» bei einem angefangenen Eintrag', () => {
  it('behält einen neuen Termin, an dem nur Kalender oder Erinnerung gewählt ist', async () => {
    await start()
    await openNew()
    const reminder = element<HTMLSelectElement>('.panel [data-f="reminder"]')
    const other = [...reminder.options].find((option) => !option.selected && !option.disabled)
    if (!other) throw new Error('Keine andere Erinnerung')
    await fill('reminder', other.value, 'change')

    await act('find-time')

    expect(running().$('.panel [data-note="find-unsaved"]')).not.toBeNull()
    expect(element<HTMLSelectElement>('.panel [data-f="reminder"]').value).toBe(other.value)
  })

  it('übernimmt Tag und Dauer eines neuen Termins, an dem nur die Zeit geändert ist', async () => {
    await start({ settings: { findTimeDuration: 30 } })
    await openNew()
    const week = running().text('.tb .ttl')
    await running().click('.panel [data-shift="week"]')
    await running().click('.panel [data-f="allDay"]')
    const [hour = '', minute = ''] = field('startTime').value.split(':')
    await fill('endTime', `${String(Number(hour) + 2).padStart(2, '0')}:${minute}`)

    await act('find-time')

    expect(running().$('.panel')).toBeNull()
    expect(running().text('.tb .seg [aria-pressed="true"]')).toBe('Zeit finden')
    expect(running().text('.tb .ttl')).not.toBe(week)
    expect(element<HTMLSelectElement>('.tb select[data-act="duration"]').value).toBe('120')
  })
})

describe('«Zurückholen»', () => {
  it('setzt den Fokus in den Titel, bei einem neuen und einem bestehenden Eintrag', async () => {
    await start()
    await openNew()
    await fill('title', 'Offerte')
    await open('sitzung')
    await bringBack()
    expect(document.activeElement).toBe(field('title'))

    await fill('location', 'Bern')
    await open('sitzung')
    await fill('location', 'A2')
    await openNew()
    await act('cancel')
    expect(running().$('.panel')).toBeNull()
    element('.toast.kept:last-child [data-act="more"]').click()
    await running().settled()
    expect(document.activeElement).toBe(field('title'))
  })

  it('verliert bei einem Doppelklick nichts', async () => {
    await start()
    await openNew()
    await fill('title', 'Offerte')
    await open('sitzung')
    await fill('location', 'A2')
    const more = element('.toast.kept [data-act="more"]')

    more.click()
    more.click()
    await running().settled()

    expect(field('title').value).toBe('Offerte')
    expect(kept()).toEqual(['«Sitzung» ist noch nicht gespeichert.'])
    await bringBack()
    expect(field('location').value).toBe('A2')
    expect(kept()).toEqual(['«Offerte» ist noch nicht gespeichert.'])
  })
})
