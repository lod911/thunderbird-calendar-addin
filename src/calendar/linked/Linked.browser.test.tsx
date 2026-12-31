// Verknüpfte Termine: aus «Zeit finden» buchen (K15.6), die Lasche «Verknüpft» (K15.7) und das
// Speichern für alle (K15.8).
import { afterEach, describe, expect, it } from 'vitest'
import { calendar, item } from '../../../tests/support/items'
import { moveTo, press, release } from '../../../tests/support/pointer'
import { type AppOptions, at, type RenderedApp, renderApp } from '../../../tests/support/render-app'
import type { Item } from '../../core/calendar/types'

let app: RenderedApp
afterEach(() => app?.unmount())

const el = <T extends HTMLElement = HTMLElement>(selector: string): T => {
  const found = app.$<T>(selector)
  if (!found) throw new Error(`Nicht gefunden: ${selector}`)
  return found
}
const texts = (selector: string) => app.$$(selector).map((node) => node.textContent)
const act = (name: string) => app.click(`.panel [data-act="${name}"]`)
async function fill(name: string, value: string): Promise<void> {
  const input = el<HTMLInputElement>(`.panel [data-f="${name}"]`)
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await app.settled()
}
const stored = (fields: (entry: Item) => unknown) =>
  app.source.items.toSorted((a, b) => (a.startMs ?? 0) - (b.startMs ?? 0)).map(fields)
const dialog = () => app.$('.dlg h2')?.textContent
const answer = (id: string) => app.click(`.dlg [data-answer="${id}"]`)
const undo = () => app.click('.toast [data-act="undo"]')

async function openItem(id: string): Promise<void> {
  const block = el(`[data-item="${id}"]`)
  press(block)
  const { left, top } = block.getBoundingClientRect()
  release({ x: left + 8, y: top + 6 })
  await app.settled()
}

describe('Aus «Zeit finden» buchen (K15.6)', () => {
  const find = (options: AppOptions = {}) =>
    renderApp({ ...options, settings: { startArea: 'findTime', ...options.settings } })
  /** Schlägt ganze Tage vor: ein Klick auf den Wochentag, ohne Zeigerweg im Raster */
  async function propose(...dates: string[]): Promise<void> {
    for (const date of dates) await app.click(`.wkh .dh[data-date="${date}"]`)
  }
  const book = () => app.click('.zs [data-act="book"]')

  it('bucht alle Vorschläge mit denselben Angaben, provisorisch und verknüpft', async () => {
    app = await find()
    await propose('2027-01-13', '2027-01-14')
    expect(app.text('.zs [data-act="book"]')).toBe('Als 2 Termine buchen …')

    await book()
    expect(app.text('.panel .ph')).toContain('Termine buchen')
    expect(texts('.panel .lktimes li')).toEqual([
      'Mi. 13. Januar, 08:00–17:00',
      'Do. 14. Januar, 08:00–17:00',
    ])
    expect(app.$('.panel [data-f="startTime"]')).toBeNull()
    expect(app.$('.panel [data-f="repeat"]')).toBeNull()
    expect(app.text('.panel [data-act="save"]')).toBe('2 Termine provisorisch buchen')
    await fill('title', 'Projektstart')
    await act('save')

    expect(app.$('.panel')).toBeNull()
    expect(stored(({ title, isProvisional, startMs }) => [title, isProvisional, startMs])).toEqual([
      ['Projektstart', true, at(13, 8)],
      ['Projektstart', true, at(14, 8)],
    ])
    expect(new Set(stored(({ linkId }) => linkId)).size).toBe(1)
    expect(app.source.items[0]?.linkId).toBeTruthy()
    expect(app.source.callsOf('addItems')).toHaveLength(1)
    expect(app.text('.toast .msg')).toBe('2 Termine provisorisch gebucht')
  })

  async function booked(options: AppOptions = {}): Promise<void> {
    app = await find(options)
    await propose('2027-01-13', '2027-01-14')
    await book()
    await fill('title', 'Projektstart')
    await act('save')
  }

  it('lässt die Liste stehen, ohne Rot, mit dem Hinweis «gebucht»', async () => {
    await booked()

    expect(app.$$('.zs ol li')).toHaveLength(2)
    expect(app.$('.zs ol .bad')).toBeNull()
    expect(app.$('.zg .slot.bad')).toBeNull()
    expect(texts('.zs ol .ok')).toEqual(['gebucht', 'gebucht'])
    expect(app.$('.zs [data-act="book"]')).toBeNull()
    expect(app.text('.zs .booked')).toContain('2 Termine gebucht')
  })

  it('zeigt mit «Anzeigen» den ersten gebuchten Termin mit seiner Lasche', async () => {
    await booked()
    await app.click('.zs .booked button')

    expect(app.text('.tb .seg [aria-pressed="true"]')).toBe('Planen')
    expect(app.text('.panel [role="tab"][aria-selected="true"]')).toBe('Verknüpft (2)')
  })

  it('nimmt das Buchen in einem Schritt zurück und bietet es wieder an', async () => {
    await booked()
    await undo()

    expect(app.source.items).toEqual([])
    expect(app.text('.zs [data-act="book"]')).toBe('Als 2 Termine buchen …')
    expect(app.$('.zs ol .ok')).toBeNull()
  })

  it('nimmt den Fehler weg, sobald dasselbe Buchen gelingt', async () => {
    app = await find()
    await propose('2027-01-13', '2027-01-14')
    await book()
    await fill('title', 'Projektstart')
    app.source.failNextWrite('Server nicht erreichbar')
    await act('save')
    expect(texts('.toast .msg')).toEqual(['Das Buchen ist nicht gelungen. Server nicht erreichbar'])

    await act('save')

    expect(texts('.toast .msg')).toEqual(['2 Termine provisorisch gebucht'])
  })

  it('bucht einen weiteren Vorschlag für sich, die gebuchten nicht noch einmal', async () => {
    await booked()
    await propose('2027-01-15')
    expect(app.text('.zs [data-act="book"]')).toBe('Als Termin buchen …')
    await book()
    expect(texts('.panel .lktimes li')).toEqual(['Fr. 15. Januar, 08:00–17:00'])
  })

  it('fragt nach den Einladungen einmal für alle und verschickt sie nur mit Ja', async () => {
    app = await find()
    await propose('2027-01-13', '2027-01-14')
    await book()
    await fill('title', 'Projektstart')
    await fill('attendees', 'vera@example.com')
    await act('save')

    expect(dialog()).toBe('Einladungen für 2 Termine senden?')
    await answer('notify')
    expect(app.source.callsOf('addItems')[0]?.[1]).toEqual({ notify: true })
    expect(app.$('.toast [data-act="undo"]')).toBeNull()
  })

  it('sagt vor dem Buchen, wenn der Server die Einladungen selbst verschickt', async () => {
    app = await find({ calendars: [calendar({ name: 'Firma', notifiesAttendees: true })] })
    await propose('2027-01-13', '2027-01-14')
    await book()
    await fill('title', 'Projektstart')
    await fill('attendees', 'vera@example.com')
    await act('save')

    expect(dialog()).toBe('Eingeladene werden benachrichtigt')
    expect(app.text('#ask-text')).toContain('Firma')
    await answer('cancel')
    expect(app.source.items).toEqual([])
    expect(app.$('.panel')).not.toBeNull()
  })

  it('behält das Formular, wenn das Buchen scheitert', async () => {
    app = await find()
    await propose('2027-01-13', '2027-01-14')
    await book()
    await fill('title', 'Projektstart')
    app.source.failNextWrite('Netz weg')
    await act('save')

    expect(app.text('.toast.bad .msg')).toContain('Netz weg')
    expect(el<HTMLInputElement>('.panel [data-f="title"]').value).toBe('Projektstart')
    expect(app.text('.zs [data-act="book"]')).toBe('Als 2 Termine buchen …')
  })

  it('folgt der Liste, wenn bei offenem Formular ein Vorschlag dazukommt', async () => {
    app = await find()
    await propose('2027-01-13')
    await book()
    await propose('2027-01-14')
    expect(app.text('.panel [data-act="save"]')).toBe('2 Termine provisorisch buchen')
  })

  it('folgt auch, wenn bei offenem Formular ein gebuchter Termin verschwindet', async () => {
    app = await find()
    await propose('2027-01-13')
    await book()
    await fill('title', 'Projektstart')
    await act('save')
    await propose('2027-01-14')
    await book()
    expect(app.text('.panel [data-act="save"]')).toBe('Termin provisorisch buchen')

    await undo()

    expect(app.text('.panel [data-act="save"]')).toBe('2 Termine provisorisch buchen')
  })

  describe('gebucht ist, was im Kalender steht (K16.1)', () => {
    /** Ein Termin von 08:00 bis 17:00, wie ihn ein ganzer Tag als Vorschlag deckt */
    const standing = (fields: Partial<Item> = {}) =>
      item({ id: 'da', title: 'Kurs', startMs: at(13, 8), endMs: at(13, 17), ...fields })

    it('auch ein Termin, der nicht aus dem Vorschlag entstand', async () => {
      app = await find({ items: [standing()] })
      await propose('2027-01-13', '2027-01-14')

      expect(texts('.zs ol .ok')).toEqual(['gebucht'])
      expect(app.$('.zs ol .bad')).toBeNull()
      expect(app.$('.zg .slot.bad')).toBeNull()
      expect(app.text('.zs [data-act="book"]')).toBe('Als Termin buchen …')

      await app.click('.zs .booked button')
      expect(el<HTMLInputElement>('.panel [data-f="title"]').value).toBe('Kurs')
    })

    it('bleibt gebucht, wenn die Verknüpfung gelöst ist', async () => {
      await booked()
      for (const { calendarId, id, recurrenceId } of [...app.source.items]) {
        await app.store.modify(app.store.find({ calendarId, id, recurrenceId }) as Item, {
          linkId: null,
        })
      }
      await app.settled()

      expect(texts('.zs ol .ok')).toEqual(['gebucht', 'gebucht'])
      expect(app.$('.zs ol .bad')).toBeNull()
    })

    it('ist wieder frei, sobald der Termin verschoben ist', async () => {
      app = await find({ items: [standing()] })
      await propose('2027-01-13')
      expect(texts('.zs ol .ok')).toEqual(['gebucht'])
      await app.store.modify(standing(), { startMs: at(15, 8), endMs: at(15, 17) })
      await app.settled()

      expect(app.$('.zs ol .ok')).toBeNull()
      expect(app.text('.zs [data-act="book"]')).toBe('Als Termin buchen …')
    })

    it('nennt weiter rot, was sich sonst noch überschneidet', async () => {
      const other = item({ id: 'x', title: 'Zahnarzt', startMs: at(13, 9), endMs: at(13, 10) })
      app = await find({ items: [standing(), other] })
      await propose('2027-01-13')

      expect(texts('.zs ol .ok')).toEqual(['gebucht'])
      expect(texts('.zs ol .bad')).toEqual(['überschneidet sich mit Zahnarzt'])
    })

    it('gilt auch für Vorschläge ausserhalb der gezeigten Woche', async () => {
      const other = item({ id: 'x', title: 'Zahnarzt', startMs: at(14, 9), endMs: at(14, 10) })
      app = await find({ items: [standing(), other] })
      await propose('2027-01-13', '2027-01-14')
      for (const _ of [1, 2, 3]) await app.click('.tb [aria-label="Nächste Woche"]')

      expect(texts('.zs ol .ok')).toEqual(['gebucht'])
      expect(texts('.zs ol .bad')).toEqual(['überschneidet sich mit Zahnarzt'])
    })

    it('warnt vor dem Klick weiterhin rot vor dem, was dort steht', async () => {
      app = await find({ items: [standing({ endMs: at(13, 9) })] })
      const column = el('.zg .fc[data-date="2027-01-13"]')
      const { left, top } = column.getBoundingClientRect()
      moveTo({ x: left + 20, y: top + 5 })
      await app.settled()

      expect(app.text('.zg .pv.bad')).toBe('08:00–09:00 · besetzt: Kurs')
    })
  })
})

/** Drei verknüpfte provisorische Termine; der dritte liegt vier Wochen später */
const group = (fields: Partial<Item> = {}) => [
  ...[13, 14].map((day) =>
    item({
      id: `t${day}`,
      title: 'Projektstart',
      startMs: at(day, 9),
      endMs: at(day, 10),
      linkId: 'g',
      isProvisional: true,
      ...fields,
    }),
  ),
  item({
    id: 'spaet',
    title: 'Projektstart',
    startMs: at(41, 9),
    endMs: at(41, 10),
    linkId: 'g',
    isProvisional: true,
    ...fields,
  }),
]
const guests: Partial<Item> = {
  isOrganizer: true,
  attendees: [{ name: '', email: 'vera@example.com', status: 'pending' }],
}

describe('Lasche «Verknüpft» (K15.7)', () => {
  async function openTab(fields: Partial<Item> = {}): Promise<void> {
    app = await renderApp({ items: group(fields) })
    await openItem('t13')
    await app.click('.panel [data-tab="linked"]')
  }

  it('erscheint nur bei einer Gruppe', async () => {
    app = await renderApp({ items: [...group(), item({ id: 'allein' })] })
    await openItem('allein')
    expect(app.$('.panel [role="tab"]')).toBeNull()

    await openItem('t13')
    expect(texts('.panel [role="tab"]')).toEqual(['Angaben', 'Verknüpft (3)'])
    expect(app.$('.panel [role="tab"][aria-selected="true"]')?.dataset.tab).toBe('data')
  })

  it('nennt alle Termine nach Datum und springt mit einem Klick dorthin', async () => {
    await openTab()
    expect(texts('.panel .lklist .go b')).toEqual([
      'Mittwoch, 13. Januar 2027',
      'Donnerstag, 14. Januar 2027',
      'Mittwoch, 10. Februar 2027',
    ])

    await app.click('.panel .lklist li:last-child .go')

    expect(app.text('.tb .ttl')).toBe('8. – 14. Februar 2027 · KW 6')
    expect(app.$('.panel .lklist li:last-child .go')?.getAttribute('aria-current')).toBe('true')
  })

  it('löscht einen einzelnen und holt ihn mit «Rückgängig» zurück', async () => {
    await openTab()
    await app.click('.panel .lklist li:nth-child(2) [data-act="delete-one"]')
    expect(stored(({ id }) => id)).toEqual(['t13', 'spaet'])
    expect(app.text('.panel [data-tab="linked"]')).toBe('Verknüpft (2)')

    await undo()
    expect(stored(({ id }) => id)).toEqual(['t13', 't14', 'spaet'])
    expect(app.text('.panel [data-tab="linked"]')).toBe('Verknüpft (3)')
  })

  it('zeigt nach dem Löschen des geöffneten den nächsten', async () => {
    await openTab()
    await app.click('.panel .lklist li.own [data-act="delete-one"]')
    expect(app.text('.panel .lklist li.own b')).toBe('Donnerstag, 14. Januar 2027')
  })

  it('löscht alle auf einmal, mit «Rückgängig» für alle in einem Schritt', async () => {
    await openTab()
    await act('delete-all')
    expect(app.source.items).toEqual([])
    expect(app.$('.panel')).toBeNull()
    expect(app.text('.toast .msg')).toBe('3 Termine gelöscht')

    await undo()
    expect(stored(({ id }) => id)).toEqual(['t13', 't14', 'spaet'])
  })

  it('löst einen oder alle aus der Verknüpfung; die Termine bleiben', async () => {
    await openTab()
    await app.click('.panel .lklist li:nth-child(2) [data-act="unlink"]')
    expect(stored(({ linkId }) => linkId)).toEqual(['g', null, 'g'])
    await undo()
    expect(stored(({ linkId }) => linkId)).toEqual(['g', 'g', 'g'])

    await act('unlink-all')
    expect(stored(({ linkId }) => linkId)).toEqual([null, null, null])
    expect(app.$('.panel [role="tab"]')).toBeNull()
    await undo()
    expect(stored(({ linkId }) => linkId)).toEqual(['g', 'g', 'g'])
  })

  it('bucht alle definitiv; sie bleiben verknüpft', async () => {
    await openTab()
    expect(app.$('.tgc .tent')).not.toBeNull()
    expect(app.text('.panel [data-act="confirm-all"]')).toBe('Alle 3 definitiv buchen')
    await act('confirm-all')

    expect(stored(({ isProvisional, linkId }) => [isProvisional, linkId])).toEqual(
      Array(3).fill([false, 'g']),
    )
    expect(app.$('.panel [data-act="confirm-all"]')).toBeNull()
    expect(app.$('.panel [data-act="keep"]')).toBeNull()
    expect(app.$('.tgc .tent')).toBeNull()
    await undo()
    expect(stored(({ isProvisional }) => isProvisional)).toEqual([true, true, true])
  })

  it('«Nur diesen behalten» bucht den geöffneten definitiv und löscht die anderen', async () => {
    await openTab()
    await act('keep')
    expect(stored(({ id, isProvisional }) => [id, isProvisional])).toEqual([['t13', false]])

    await undo()
    expect(stored(({ id, isProvisional }) => [id, isProvisional])).toEqual([
      ['t13', true],
      ['t14', true],
      ['spaet', true],
    ])
  })

  it('löscht keinen, wenn der behaltene sich nicht buchen lässt', async () => {
    await openTab()
    app.source.failNextWrite('Netz weg')
    await act('keep')
    expect(app.source.items).toHaveLength(3)
    expect(app.text('.toast.bad .msg')).toContain('0 von 3')
  })

  it('fragt vor dem Löschen einmal nach den Absagen', async () => {
    await openTab(guests)
    await act('delete-all')
    expect(dialog()).toBe('Absagen für 3 Termine senden?')
    await answer('cancel')
    expect(app.source.items).toHaveLength(3)

    await act('delete-all')
    await answer('notify')
    expect(app.source.callsOf('deleteItem').map(([, options]) => options)).toEqual(
      Array(3).fill({ notify: true }),
    )
    expect(app.$('.toast [data-act="undo"]')).toBeNull()
  })

  it('verlangt bei ungespeicherten Angaben vor dem Lösen und Löschen «Speichern»', async () => {
    app = await renderApp({ items: group() })
    await openItem('t13')
    await fill('title', 'Halb getippt')
    await app.click('.panel [data-tab="linked"]')

    expect(app.text('.panel [data-note="linked-unsaved"]')).toContain('zuerst speichern')
    expect(el<HTMLButtonElement>('.panel .lklist [data-act="unlink"]').disabled).toBe(true)
    expect(el<HTMLButtonElement>('.panel .lklist [data-act="delete-one"]').disabled).toBe(true)
    expect(el<HTMLButtonElement>('.panel [data-act="delete-all"]').disabled).toBe(true)
    await app.click('.panel [data-tab="data"]')
    expect(el<HTMLInputElement>('.panel [data-f="title"]').value).toBe('Halb getippt')
  })

  it('springt auch bei ungespeicherten Angaben, sie lassen sich zurückholen (E39)', async () => {
    app = await renderApp({ items: group() })
    await openItem('t13')
    await fill('title', 'Halb getippt')
    await app.click('.panel [data-tab="linked"]')

    await app.click('.panel .lklist li:nth-child(2) .go')
    await app.click('.panel [data-tab="data"]')

    expect(el<HTMLInputElement>('.panel [data-f="title"]').value).toBe('Projektstart')
    expect(texts('.toast.kept .msg')).toEqual(['«Halb getippt» ist noch nicht gespeichert.'])
    await app.click('.toast.kept [data-act="more"]')
    await app.click('.panel [data-tab="data"]')
    expect(el<HTMLInputElement>('.panel [data-f="title"]').value).toBe('Halb getippt')
    expect(app.$('.toast.kept')).toBeNull()
  })

  it('lässt einen Eintrag offen, der während des Löschens aufging', async () => {
    app = await renderApp({ items: group() })
    await openItem('t13')
    await app.click('.panel [data-tab="linked"]')
    const goOn = app.source.holdWrites()
    await app.click('.panel .lklist li.own [data-act="delete-one"]')
    await app.click('.tb [data-act="new-task"]')
    await fill('title', 'Unterwegs')
    goOn()
    await app.settled()

    expect(app.source.items.some(({ id }) => id === 't13')).toBe(false)
    expect(el<HTMLInputElement>('.panel [data-f="title"]').value).toBe('Unterwegs')
    expect(app.$('.toast.kept')).toBeNull()
  })

  it('zeigt die Lasche nicht, wenn ein anderer eingeladen hat', async () => {
    app = await renderApp({ items: group({ isInvitation: true, ownStatus: 'accepted' }) })
    await openItem('t13')
    expect(app.$('.panel [role="tab"]')).toBeNull()
  })

  it('ein einzelner provisorischer Termin lässt sich bei den Angaben definitiv buchen', async () => {
    app = await renderApp({ items: [item({ id: 'einer', isProvisional: true })] })
    await openItem('einer')
    await act('confirm-one')
    expect(app.source.items[0]?.isProvisional).toBe(false)
    expect(app.$('.panel [data-act="confirm-one"]')).toBeNull()
  })
})

describe('Speichern für alle verknüpften (K15.8)', () => {
  async function edit(name: string, value: string, fields: Partial<Item> = {}): Promise<void> {
    app = await renderApp({ items: group(fields) })
    await openItem('t13')
    await fill(name, value)
    await act('save')
  }

  it('fragt «Nur dieser» oder «Alle verknüpften»; abgebrochen bleibt alles', async () => {
    await edit('title', 'Neu')
    expect(dialog()).toBe('Dieser Termin ist verknüpft')
    expect(texts('.dlg .acts button')).toEqual(['Abbrechen', 'Alle verknüpften (3)', 'Nur dieser'])
    await answer('cancel')
    expect(app.source.callsOf('modifyItem')).toEqual([])
    expect(app.$('.panel')).not.toBeNull()

    await act('save')
    await answer('this')
    expect(stored(({ title }) => title)).toEqual(['Neu', 'Projektstart', 'Projektstart'])
  })

  it('überträgt auf alle, Datum und Zeit bleiben, «Rückgängig» gilt für alle', async () => {
    await edit('title', 'Neu')
    await answer('linked')

    expect(stored(({ title, startMs }) => [title, startMs])).toEqual([
      ['Neu', at(13, 9)],
      ['Neu', at(14, 9)],
      ['Neu', at(41, 9)],
    ])
    expect(app.text('.toast .msg')).toBe('3 Termine gespeichert')
    expect(app.$('.panel')).toBeNull()
    await undo()
    expect(stored(({ title }) => title)).toEqual(Array(3).fill('Projektstart'))
  })

  it('fragt nicht, wenn sich nur die Zeit ändert', async () => {
    await edit('startTime', '11:00')
    expect(app.$('.dlg')).toBeNull()
    expect(stored(({ startMs }) => startMs)).toEqual([at(13, 11), at(14, 9), at(41, 9)])
  })

  it('fragt danach einmal, ob die Eingeladenen eine Mail erhalten', async () => {
    await edit('title', 'Neu', guests)
    await answer('linked')
    expect(dialog()).toBe('Eingeladene über 3 Termine benachrichtigen?')
    await answer('silent')
    expect(app.source.callsOf('modifyItem')).toHaveLength(3)
  })

  it('nennt nach einem Fehler, wie viele gespeichert sind', async () => {
    await edit('title', 'Neu')
    app.source.failNextWrite('Netz weg')
    await answer('linked')
    expect(app.text('.toast.bad .msg')).toContain('0 von 3')
    expect(app.$('.panel')).not.toBeNull()
  })
})
