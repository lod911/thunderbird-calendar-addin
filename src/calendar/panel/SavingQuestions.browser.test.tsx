// Rückfragen beim Speichern: Kommt währenddessen ein anderer Eintrag ins Feld und fragt auch er,
// geht am ersten nichts verloren. Und nach «ganze Serie» gilt das nächste Speichern nicht still
// wieder allen Vorkommen.
import { afterEach, describe, expect, it } from 'vitest'
import { calendar, item } from '../../../tests/support/items'
import { press, release } from '../../../tests/support/pointer'
import { type AppOptions, at, type RenderedApp, renderApp } from '../../../tests/support/render-app'
import type { Item } from '../../core/calendar/types'
import type { BegunEntry, TabPanel } from '../../core/panel/other-tab'

let app: RenderedApp
afterEach(() => app?.unmount())

/** Wie das Experiment: Die Kennung eines Vorkommens ist sein Beginn */
const idAt = (ms: number) =>
  new Date(ms).toISOString().replaceAll('-', '').replaceAll(':', '').replace('.000', '')
const occurrence = (id: string, day: number, more: Partial<Item> = {}): Item =>
  item({
    id,
    title: id,
    recurrenceId: idAt(at(day, 9)),
    isSeries: true,
    startMs: at(day, 9),
    endMs: at(day, 10),
    ...more,
  })

const field = (name: string): HTMLInputElement => {
  const found = app.$<HTMLInputElement>(`.panel [data-f="${name}"]`)
  if (!found) throw new Error(`Kein Feld «${name}»`)
  return found
}
async function fill(name: string, value: string, event = 'input'): Promise<void> {
  const input = field(name)
  input.focus()
  input.value = value
  input.dispatchEvent(new Event(event, { bubbles: true }))
  await app.settled()
}
async function open(id: string): Promise<void> {
  release(press(app.$(`[data-item="${id}"]`) as HTMLElement))
  await app.settled()
}
const save = () => app.click('.panel [data-act="save"]')
const answer = (id: string) => app.click(`.dlg [data-answer="${id}"]`)
const bringBack = () => app.click('.toast.kept [data-act="more"]')
const writes = () => app.source.callsOf('modifyItem')

describe('Eine Rückfrage, die eine andere verdrängt', () => {
  /** Was diese Lasche der anderen meldet */
  let panel: TabPanel | null = null
  const told = (): BegunEntry[] => panel?.begun() ?? []
  const start = async (options: AppOptions = {}) => {
    app = await renderApp({
      items: [occurrence('Sitzung', 12), occurrence('Probe', 13)],
      otherTab: {
        connect: (connected) => {
          panel = connected
          return () => {
            panel = null
          }
        },
        changed: () => {},
        ask: () => {},
        bringBack: () => {},
      },
      ...options,
    })
  }
  /** «Sitzung» wartet auf den Umfang, da kommt «Probe» ins Feld und fragt ebenfalls */
  async function displace(): Promise<void> {
    await open('Sitzung')
    await fill('location', 'A2')
    await save()
    expect(app.$$('.dlg')).toHaveLength(1)
    await open('Probe')
    await fill('location', 'B2')
    await save()
    expect(app.$$('.dlg')).toHaveLength(1)
  }

  it('gilt als abgebrochen: Der erste Eintrag lässt sich zurückholen und einmal speichern', async () => {
    await start()
    await displace()
    await answer('this')
    expect(writes()).toHaveLength(1)
    expect(writes()[0]?.[0]).toMatchObject({ id: 'Probe' })

    await bringBack()
    expect(field('title').value).toBe('Sitzung')
    expect(field('location').value).toBe('A2')
    await save()
    await answer('this')

    expect(writes()).toHaveLength(2)
    expect(writes()[1]).toMatchObject([{ id: 'Sitzung' }, { location: 'A2' }, { scope: 'this' }])
    expect(app.$('.panel')).toBeNull()
  })

  it('lässt den ersten Eintrag als angefangen gelten, während der zweite gespeichert wird', async () => {
    await start()
    await displace()
    const letThrough = app.source.holdWrites()
    await answer('this')

    const begun = told().map(({ text, isSaving }) => ({ text, isSaving }))
    letThrough()
    await app.settled()

    expect(begun).toContainEqual({
      text: '«Sitzung» ist noch nicht gespeichert.',
      isSaving: false,
    })
  })

  it('nimmt dem zweiten Eintrag den gestrichelten Platz nicht weg', async () => {
    await start()
    const pending = () => app.$$('.pend').map((found) => found.dataset.item)
    await open('Probe')
    await fill('location', 'B2')
    await save()
    const alone = pending()
    await answer('cancel')
    app.unmount()

    await start()
    await displace()

    expect(alone).toContain('Probe')
    expect(pending()).toEqual(alone)
  })

  it('gilt auch für die Frage, was von der Mail gespeichert wird', async () => {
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
    const letter = (id: string, day: number) =>
      item({ id, title: id, startMs: at(day, 9), endMs: at(day, 10), mail })
    await start({
      calendars: [calendar(), calendar({ id: 'cloud', name: 'Wolke', type: 'caldav' })],
      items: [letter('Brief', 12), letter('Karte', 13), occurrence('Probe', 14)],
    })
    await open('Brief')
    await fill('calendar', 'cloud', 'change')
    await save()
    await open('Karte')
    await fill('calendar', 'cloud', 'change')
    await save()
    expect(app.$$('.dlg')).toHaveLength(1)
    // Auch eine Rückfrage anderer Art verdrängt sie
    await open('Probe')
    await fill('location', 'B2')
    await save()
    expect(app.$$('.dlg')).toHaveLength(1)
    await answer('this')
    expect(app.$('.dlg')).toBeNull()
    expect(told().map((entry) => entry.isSaving)).toEqual([false, false])

    await bringBack()
    const title = field('title').value
    expect(field('calendar').value).toBe('cloud')
    await save()
    await answer('remember')

    const moves = app.source.callsOf('moveItem')
    expect(moves).toHaveLength(1)
    expect(moves[0]?.slice(0, 2)).toMatchObject([{ id: title }, { calendarId: 'cloud' }])
  })

  it('beginnt mit dem Fokus im neuen Dialog', async () => {
    await start()
    await displace()

    expect(document.activeElement?.closest('.dlg')).not.toBeNull()
  })
})

describe('Ein Eintrag, der bei offener Rückfrage ins Feld kommt', () => {
  it('holt den Fokus nicht hinter den Dialog', async () => {
    app = await renderApp({ items: [occurrence('Sitzung', 12), occurrence('Probe', 13)] })
    await open('Sitzung')
    await fill('location', 'A2')
    await save()
    expect(document.activeElement?.closest('.dlg')).not.toBeNull()

    await app.click('.tb [data-act="new-event"]')

    expect(field('title').value).toBe('')
    expect(document.activeElement?.closest('.dlg')).not.toBeNull()
  })
})

describe('Weiterschreiben, während die ganze Serie verschoben wird', () => {
  /** Thunderbird verschiebt alle Vorkommen; ihre Kennungen wandern mit der Zeit mit */
  function shiftWholeSeries(): void {
    const { source } = app
    const modify = source.modifyItem
    source.modifyItem = async (ref, changes, options) => {
      const before = source.items.find(
        (entry) => entry.id === ref.id && entry.recurrenceId === ref.recurrenceId,
      )?.startMs
      const saved = await modify(ref, changes, options)
      if (options?.scope !== 'all' || typeof changes.startMs !== 'number') return saved
      const step = changes.startMs - (before ?? 0)
      const shifted = source.items.map((entry) => {
        if (entry.id !== ref.id || entry.startMs === null || entry.endMs === null) return entry
        const isMoved = entry.recurrenceId === ref.recurrenceId
        const startMs = isMoved ? entry.startMs : entry.startMs + step
        const endMs = isMoved ? entry.endMs : entry.endMs + step
        return { ...entry, startMs, endMs, recurrenceId: idAt(startMs) }
      })
      source.items.splice(0, source.items.length, ...shifted)
      return { ...saved, startMs: shifted[0]?.startMs ?? null, endMs: shifted[0]?.endMs ?? null }
    }
  }
  /** Speichert die offenen Eingaben für die ganze Serie und tippt währenddessen einen Titel */
  async function saveAllAndType(title: string): Promise<void> {
    const letThrough = app.source.holdWrites()
    await save()
    await answer('all')
    await fill('title', title)
    letThrough()
    await app.settled()
    expect(field('title').value).toBe(title)
  }

  it('fragt beim nächsten Speichern wieder und meint das verschobene Vorkommen', async () => {
    app = await renderApp({ items: [occurrence('Sitzung', 5), occurrence('Sitzung', 12)] })
    shiftWholeSeries()
    await open('Sitzung')
    await fill('startTime', '11:00')
    await saveAllAndType('Sitzung Bau')
    expect(field('startTime').value).toBe('11:00')

    await save()
    expect(writes()).toHaveLength(1)
    await answer('this')

    expect(writes()).toHaveLength(2)
    const [ref, changes, options] = writes()[1] ?? []
    expect(ref).toMatchObject({ id: 'Sitzung', recurrenceId: idAt(at(12, 11)) })
    expect(changes).toEqual({ title: 'Sitzung Bau' })
    expect(options).toMatchObject({ scope: 'this' })
    expect(app.$('.panel')).toBeNull()
  })

  it('trifft nicht den Nachbarn, dessen Kennung jetzt die alte ist', async () => {
    // Alle zwei Stunden: Rückt die Serie um zwei Stunden, trägt der Nachbar von 7 Uhr die Kennung
    // des geöffneten Vorkommens
    app = await renderApp({
      items: [7, 9].map((hour) =>
        occurrence('Sitzung', 12, {
          recurrenceId: idAt(at(12, hour)),
          startMs: at(12, hour),
          endMs: at(12, hour + 1),
        }),
      ),
    })
    shiftWholeSeries()
    release(press(app.$$('[data-item="Sitzung"]')[1] as HTMLElement))
    await app.settled()
    expect(field('startTime').value).toBe('09:00')
    await fill('startTime', '11:00')
    await saveAllAndType('Sitzung Bau')
    expect(app.source.items.map((entry) => entry.recurrenceId)).toContain(idAt(at(12, 9)))

    await save()
    await answer('this')

    expect(writes()).toHaveLength(2)
    expect(writes()[1]).toMatchObject([
      { recurrenceId: idAt(at(12, 11)) },
      { title: 'Sitzung Bau' },
      { scope: 'this' },
    ])
  })

  it('speichert nichts, solange das Vorkommen sich nicht wiederfinden lässt; die Eingaben bleiben', async () => {
    app = await renderApp({ items: [occurrence('Sitzung', 5), occurrence('Sitzung', 12)] })
    shiftWholeSeries()
    await open('Sitzung')
    await fill('startTime', '11:00')
    const read = app.source.getItems
    app.source.getItems = async () => {
      throw new Error('Server nicht erreichbar')
    }
    await saveAllAndType('Sitzung Bau')
    app.source.getItems = read

    await save()
    await answer('this')

    expect(app.source.items.map((entry) => entry.title)).toEqual(['Sitzung', 'Sitzung'])
    // Nur das Vorkommen dieser Woche, nichts Erfundenes daneben
    expect(app.$$('.blk[data-item="Sitzung"]')).toHaveLength(1)
    expect(field('title').value).toBe('Sitzung Bau')
    expect(app.$('.toast[role="alert"]')).not.toBeNull()
  })
})
