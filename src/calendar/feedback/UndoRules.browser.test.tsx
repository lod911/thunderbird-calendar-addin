// «Rückgängig» und Fehler in mehreren Meldungen, am echten Speicher: Jeder Knopf nimmt genau seine
// eigene Aktion zurück, und was er nicht mehr sicher zurücknehmen kann, bietet er nicht an.
import { render } from 'preact'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installFakeMessenger } from '../../../tests/support/fake-messenger'
import { type FakeSource, fakeSource } from '../../../tests/support/fake-source'
import { calendar, item } from '../../../tests/support/items'
import '../calendar.css'
import type { Item } from '../../core/calendar/types'
import { draftOf } from '../../core/panel/draft'
import { DEFAULT_SETTINGS } from '../../core/settings/settings'
import { CalendarStore } from '../../core/store/calendar-store'
import { type Actions, ActionsProvider, useActions } from '../actions'
import { AppContext, type AppServices } from '../app-context'
import { useLinkedActions } from '../linked/linked-actions'

let root: HTMLElement
let actions: Actions
let linked: ReturnType<typeof useLinkedActions>
let store: CalendarStore
let source: FakeSource
let deadlines: number
const SECONDS = 7
const HOUR = 3_600_000
const at = (d: number, h = 0) => new Date(2027, 0, d, h).getTime()

beforeEach(() => {
  installFakeMessenger()
  root = document.createElement('div')
  root.id = 'app'
  document.body.append(root)
  deadlines = 0
  const original = window.setTimeout.bind(window)
  vi.spyOn(window, 'setTimeout').mockImplementation(((run: () => void, delay = 0) => {
    if (delay !== SECONDS * 1000) return original(run, delay)
    deadlines += 1
    return 0
  }) as typeof window.setTimeout)
})
afterEach(() => {
  render(null, root)
  store.stop()
  root.remove()
  vi.restoreAllMocks()
})

function Grab() {
  actions = useActions()
  linked = useLinkedActions()
  return null
}
const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 60))

async function open(items: Item[]): Promise<void> {
  source = fakeSource(items, [calendar(), calendar({ id: 'private', name: 'Privat' })])
  store = new CalendarStore(source, { reloadDelayMs: 0 })
  await store.start()
  await store.show(at(11), at(18))
  const services = {
    settings: { ...DEFAULT_SETTINGS, toastSeconds: SECONDS },
    store,
  } as AppServices
  render(
    <AppContext.Provider value={services}>
      <ActionsProvider>
        <Grab />
      </ActionsProvider>
    </AppContext.Provider>,
    root,
  )
  await settled()
}

const toastsShown = () => [...root.querySelectorAll<HTMLElement>('.toast')]
const messages = () => toastsShown().map((entry) => entry.querySelector('.msg')?.textContent)
const toastOf = (message: string) =>
  toastsShown().find((entry) => entry.querySelector('.msg')?.textContent === message)
const undoButton = (message: string) =>
  toastOf(message)?.querySelector<HTMLElement>('[data-act="undo"]') ?? null
/** Die Meldungen, die «Rückgängig» anbieten */
const undoable = () => messages().filter((message) => message && undoButton(message))
async function undo(message: string): Promise<void> {
  const button = undoButton(message)
  if (!button) throw new Error(`Kein «Rückgängig»: ${message}`)
  button.click()
  await settled()
}

/** Der Eintrag, wie ihn die Ansicht gerade zeigt */
function shown(title: string, startMs?: number): Item {
  const found = store
    .itemsIn(at(11), at(18))
    .find((entry) => entry.title === title && (startMs === undefined || entry.startMs === startMs))
  if (!found) throw new Error(`Nicht in der Ansicht: ${title}`)
  return found
}
const inView = () =>
  store
    .itemsIn(at(11), at(18))
    .map((entry) => entry.title)
    .toSorted()
const stored = (title: string) => source.items.filter((entry) => entry.title === title)

const later = (entry: Item, hours: number) => ({
  startMs: (entry.startMs ?? 0) + hours * HOUR,
  endMs: (entry.endMs ?? 0) + hours * HOUR,
})
async function shift(title: string, message: string, hours = 1): Promise<void> {
  const entry = shown(title)
  await actions.change(entry, later(entry, hours), message)
  await settled()
}
/** Löscht ein Vorkommen und antwortet auf die Frage nach dem Umfang mit «Nur dieses» */
async function removeOne(occurrence: Item): Promise<void> {
  const run = actions.remove(occurrence)
  await settled()
  root.querySelector<HTMLElement>('.dlg [data-answer="this"]')?.click()
  await run
  await settled()
}

describe('«Rückgängig» in einer älteren Meldung', () => {
  it('wirkt bei verschiedenen Einträgen unabhängig, auch die ältere zuerst', async () => {
    await open([item({ title: 'Sitzung' }), item({ title: 'Kunde' })])
    await shift('Sitzung', 'Sitzung verschoben')
    await actions.remove(shown('Kunde'))
    await settled()
    expect(undoable()).toEqual(['Gelöscht: Kunde', 'Sitzung verschoben'])

    await undo('Sitzung verschoben')
    expect(stored('Sitzung')[0]?.startMs).toBe(at(12, 9))
    expect(stored('Kunde')).toEqual([])

    await undo('Gelöscht: Kunde')
    expect(stored('Kunde')).toHaveLength(1)
    expect(messages()).toEqual([])
  })

  it('verschwindet, wenn derselbe Eintrag noch einmal verschoben wird; der Text bleibt', async () => {
    await open([item({ title: 'Sitzung' })])
    await shift('Sitzung', 'Erstes Mal')
    await shift('Sitzung', 'Zweites Mal')

    expect(messages()).toEqual(['Zweites Mal', 'Erstes Mal'])
    expect(undoable()).toEqual(['Zweites Mal'])

    await undo('Zweites Mal')
    expect(stored('Sitzung')[0]?.startMs).toBe(at(12, 10))
  })

  it('verschwindet, wenn ein zweites Vorkommen derselben Serie gelöscht wird', async () => {
    const occurrence = (d: number) =>
      item({
        id: 'serie',
        title: 'Standup',
        isSeries: true,
        recurrenceId: String(d),
        startMs: at(d, 9),
        endMs: at(d, 10),
      })
    await open([occurrence(12), occurrence(13)])
    await removeOne(shown('Standup', at(12, 9)))
    await removeOne(shown('Standup', at(13, 9)))
    expect(messages()).toEqual(['Gelöscht: Standup', 'Gelöscht: Standup'])

    const buttons = toastsShown().map((entry) => entry.querySelector('[data-act="undo"]') !== null)
    expect(buttons).toEqual([true, false])

    await undo('Gelöscht: Standup')
    expect(stored('Standup').map(({ startMs }) => startMs)).toEqual([at(13, 9)])
  })

  it('verschwindet nach dem Umziehen, sobald der Eintrag im neuen Kalender bearbeitet wird', async () => {
    await open([item({ title: 'Sitzung' })])
    await actions.move(shown('Sitzung'), { calendarId: 'private' }, {}, () => 'Umgezogen')
    await settled()
    await actions.change(shown('Sitzung'), { location: 'Bern' }, 'Bearbeitet')
    await settled()

    expect(undoable()).toEqual(['Bearbeitet'])
    await undo('Bearbeitet')
    expect(stored('Sitzung')).toMatchObject([{ calendarId: 'private' }])
  })

  it('verschwindet nach dem Umwandeln, sobald der neue Eintrag bearbeitet wird', async () => {
    await open([item({ title: 'Sitzung' })])
    await actions.move(shown('Sitzung'), { type: 'task' }, {}, () => 'Umgewandelt')
    await settled()
    await actions.change(shown('Sitzung'), { location: 'Bern' }, 'Bearbeitet')
    await settled()

    expect(undoable()).toEqual(['Bearbeitet'])
    expect(stored('Sitzung')).toMatchObject([{ type: 'task', location: 'Bern' }])
  })

  it('verschwindet, wenn der verschobene Eintrag gelöscht wird: Er taucht nicht wieder auf', async () => {
    await open([item({ title: 'Sitzung' })])
    await shift('Sitzung', 'Verschoben')
    await actions.remove(shown('Sitzung'))
    await settled()

    expect(messages()).toEqual(['Gelöscht: Sitzung', 'Verschoben'])
    expect(undoable()).toEqual(['Gelöscht: Sitzung'])
    expect(inView()).toEqual([])

    await undo('Gelöscht: Sitzung')
    expect(stored('Sitzung')[0]?.startMs).toBe(at(12, 10))
  })

  it('verschwindet schon, während die spätere Änderung noch gespeichert wird', async () => {
    await open([item({ title: 'Sitzung' })])
    await shift('Sitzung', 'Erstes Mal')
    const release = source.holdWrites()
    const entry = shown('Sitzung')
    const saving = actions.change(entry, later(entry, 1), 'Zweites Mal')
    await settled()

    expect(messages()).toEqual(['Erstes Mal'])
    expect(undoable()).toEqual([])
    release()
    await saving
  })

  it('verschwindet bei einer Gruppe, sobald einer ihrer Termine geändert wird, sonst nicht', async () => {
    await open([
      item({ title: 'A', linkId: 'gruppe' }),
      item({ title: 'B', linkId: 'gruppe' }),
      item({ title: 'Kunde' }),
    ])
    await linked.unlink([shown('A'), shown('B')])
    await settled()
    const all = messages()[0] ?? ''

    await shift('Kunde', 'Kunde verschoben')
    expect(undoable()).toEqual(['Kunde verschoben', all])

    await shift('B', 'B verschoben')
    expect(messages()).toEqual(['B verschoben', 'Kunde verschoben', all])
    expect(undoable()).toEqual(['B verschoben', 'Kunde verschoben'])
  })

  it('verschwindet beim einzelnen Termin, wenn danach die ganze Gruppe gelöscht wird', async () => {
    await open([item({ title: 'A', linkId: 'gruppe' }), item({ title: 'B', linkId: 'gruppe' })])
    await shift('A', 'A verschoben')
    await linked.remove([shown('A'), shown('B')])
    await settled()

    expect(messages()).toHaveLength(2)
    expect(undoable()).toEqual([messages()[0]])
    await undo(messages()[0] ?? '')
    expect(source.items).toHaveLength(2)
    expect(stored('A')[0]?.startMs).toBe(at(12, 10))
  })

  it('beginnt die Frist der älteren Meldung nicht neu, wenn der Knopf verschwindet', async () => {
    await open([item({ title: 'Sitzung' })])
    await shift('Sitzung', 'Erstes Mal')
    await shift('Sitzung', 'Zweites Mal')

    expect(undoable()).toEqual(['Zweites Mal'])
    expect(deadlines).toBe(2)
  })
})

describe('Eine Bearbeitung, während eine frühere Aktion noch schreibt', () => {
  it('behält ihr «Rückgängig»; die Gruppe, die danach fertig umgezogen ist, hat keines', async () => {
    await open([
      item({ id: 'a', title: 'A', linkId: 'gruppe' }),
      item({ id: 'b', title: 'B', linkId: 'gruppe' }),
    ])
    const release = source.holdWrites('b')
    const draft = { ...draftOf(shown('A')), calendarId: 'private' }
    const moving = linked.saveAll(draft, [shown('A'), shown('B')])
    await settled()
    expect(stored('A')).toMatchObject([{ calendarId: 'private' }])

    await actions.change(shown('A'), { location: 'Bern' }, 'A bearbeitet')
    release()
    await moving
    await settled()

    expect(source.items.map(({ calendarId }) => calendarId)).toEqual(['private', 'private'])
    expect(messages()).toHaveLength(2)
    expect(messages()[1]).toBe('A bearbeitet')
    expect(undoable()).toEqual(['A bearbeitet'])
  })

  it('nimmt der Gruppe nichts, wenn sie einen fremden Termin betrifft', async () => {
    await open([
      item({ id: 'a', title: 'A', linkId: 'gruppe' }),
      item({ id: 'b', title: 'B', linkId: 'gruppe' }),
      item({ title: 'Kunde' }),
    ])
    const release = source.holdWrites('b')
    const unlinking = linked.unlink([shown('A'), shown('B')])
    await settled()
    await shift('Kunde', 'Kunde verschoben')
    release()
    await unlinking
    await settled()

    expect(messages()).toHaveLength(2)
    expect(undoable()).toEqual(messages())
  })

  it('nimmt dem Buchen «Rückgängig», wenn ein schon sichtbarer Termin währenddessen geändert wird', async () => {
    await open([])
    const entry = item({ title: 'Sitzung' })
    const slots = [12, 13].map((day) => ({ startMs: at(day, 9), endMs: at(day, 10) }))
    const release = source.holdWrites()
    const booking = linked.book(entry, entry, slots, 'buchen')
    await settled()
    source.holdWrites('anderer Termin')
    await actions.change(shown('Sitzung'), { location: 'Bern' }, 'Bearbeitet')
    release()
    await booking
    await settled()

    expect(messages()).toHaveLength(2)
    expect(undoable()).toEqual(['Bearbeitet'])
  })

  it('behält ihr «Rückgängig», auch wenn die ältere Änderung am selben Termin später fertig ist', async () => {
    await open([item({ title: 'Sitzung' })])
    const release = source.holdWrites()
    const entry = shown('Sitzung')
    const first = actions.change(entry, later(entry, 1), 'Ältere')
    await settled()
    // Die erste Änderung wartet weiter, die zweite nicht
    source.holdWrites('anderer Termin')
    await actions.change(shown('Sitzung'), { location: 'Bern' }, 'Neuere')
    release()
    await first
    await settled()

    expect(messages()).toEqual(['Ältere', 'Neuere'])
    expect(undoable()).toEqual(['Neuere'])
  })

  it('nimmt dem Umziehen «Rückgängig», wenn der Termin währenddessen geändert wird', async () => {
    await open([item({ title: 'Sitzung' })])
    const release = source.holdWrites()
    const moving = actions.move(shown('Sitzung'), { calendarId: 'private' }, {}, () => 'Umgezogen')
    await settled()
    const changing = actions.change(shown('Sitzung'), { location: 'Bern' }, 'Bearbeitet')
    release()
    await Promise.all([moving, changing])
    await settled()

    expect(messages()).toContain('Umgezogen')
    expect(undoable()).not.toContain('Umgezogen')
  })
})

describe('Ein Fehler und die nächste Meldung', () => {
  it('geht, sobald dieselbe Änderung gelingt', async () => {
    await open([item({ title: 'Sitzung' })])
    source.failNextWrite('Server nicht erreichbar')
    await shift('Sitzung', 'Verschoben')
    expect(messages()[0]).toContain('Server nicht erreichbar')

    await shift('Sitzung', 'Verschoben')

    expect(messages()).toEqual(['Verschoben'])
  })

  it('bleibt, wenn etwas anderes gelingt', async () => {
    await open([item({ title: 'Sitzung' }), item({ title: 'Kunde' })])
    source.failNextWrite('Server nicht erreichbar')
    await shift('Sitzung', 'Verschoben')

    await shift('Kunde', 'Kunde verschoben')

    expect(messages()).toHaveLength(2)
    expect(messages()[1]).toContain('Server nicht erreichbar')
  })

  it('geht, wenn «Rückgängig» gescheitert ist und der Eintrag danach geändert wird', async () => {
    await open([item({ title: 'Sitzung' })])
    await shift('Sitzung', 'Verschoben')
    source.failNextWrite('Server nicht erreichbar')
    await undo('Verschoben')
    expect(messages()).toHaveLength(1)
    expect(messages()[0]).toContain('Server nicht erreichbar')

    await shift('Sitzung', 'Noch einmal verschoben')
    expect(messages()).toEqual(['Noch einmal verschoben'])
  })
})
