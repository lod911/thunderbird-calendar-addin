// Verknüpfte Termine ausserhalb der Lasche «Verknüpft»: Löschen fragt (K16.2), Verschieben weist
// auf die anderen hin (K16.3).
import { afterEach, describe, expect, it } from 'vitest'
import { calendar, item } from '../../../tests/support/items'
import { centerOf, dragTo, press, release } from '../../../tests/support/pointer'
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
const answer = (id: string) => app.click(`.dlg [data-answer="${id}"]`)
const toast = () => app.text('.toast .msg')
const days = () =>
  app.source.items.map(({ startMs }) => new Date(startMs ?? 0).getDate()).toSorted((a, b) => a - b)

/** Verknüpfte Termine von 09:00 bis 10:00 an diesen Tagen des Januars */
const group = (dates: number[], fields: Partial<Item> = {}) =>
  dates.map((day) =>
    item({
      id: `t${day}`,
      title: 'Projektstart',
      startMs: at(day, 9),
      endMs: at(day, 10),
      linkId: 'g',
      ...fields,
    }),
  )
const start = async (options: AppOptions = {}) => {
  app = await renderApp({ items: group([13, 14, 27]), ...options })
}
async function choose(id: string, label: string): Promise<void> {
  const { x, y } = centerOf(el(`[data-item="${id}"]`))
  el(`[data-item="${id}"]`).dispatchEvent(
    new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y }),
  )
  await app.settled()
  const line = app.$$<HTMLElement>('.ctx [role="menuitem"]').find((l) => l.textContent === label)
  if (!line) throw new Error(`Kein Befehl «${label}»`)
  line.click()
  await app.settled()
}
async function openItem(id: string): Promise<void> {
  const block = el(`[data-item="${id}"]`)
  press(block)
  const { left, top } = block.getBoundingClientRect()
  release({ x: left + 8, y: top + 6 })
  await app.settled()
}

describe('Löschen fragt, wie weit es reicht (K16.2)', () => {
  it('nennt den Termin und die anderen mit Datum und Zeit; abgebrochen bleibt alles', async () => {
    await start()
    await choose('t13', 'Löschen')

    expect(app.text('.dlg h2')).toBe('Dieser Termin ist verknüpft')
    expect(app.text('#ask-text')).toContain('«Projektstart» vom Mi. 13. Januar, 09:00–10:00')
    expect(texts('.dlg .lktimes li')).toEqual([
      'Do. 14. Januar, 09:00–10:00',
      'Mi. 27. Januar, 09:00–10:00',
    ])
    expect(texts('.dlg .acts button')).toEqual(['Abbrechen', 'Alle verknüpften (3)', 'Nur dieser'])
    expect(document.activeElement?.textContent).toBe('Nur dieser')

    await answer('cancel')
    expect(days()).toEqual([13, 14, 27])
  })

  it('löscht mit «Nur dieser» den einen, mit «Rückgängig»', async () => {
    await start()
    await choose('t13', 'Löschen')
    await answer('this')

    expect(days()).toEqual([14, 27])
    expect(toast()).toBe('Gelöscht: Projektstart')
    await app.click('.toast [data-act="undo"]')
    expect(days()).toEqual([13, 14, 27])
  })

  it('löscht mit «Alle verknüpften» die ganze Gruppe, «Rückgängig» holt alle zurück', async () => {
    await start()
    await choose('t13', 'Löschen')
    await answer('linked')

    expect(days()).toEqual([])
    expect(toast()).toBe('3 Termine gelöscht')
    await app.click('.toast [data-act="undo"]')
    expect(days()).toEqual([13, 14, 27])
  })

  it('fragt auch beim Papierkorb im seitlichen Feld und schliesst es danach', async () => {
    await start()
    await openItem('t13')
    await app.click('.panel [data-act="delete"]')
    expect(app.text('.dlg h2')).toBe('Dieser Termin ist verknüpft')
    await answer('cancel')
    expect(app.$('.panel')).not.toBeNull()

    await app.click('.panel [data-act="delete"]')
    await answer('linked')
    expect(days()).toEqual([])
    expect(app.$('.panel')).toBeNull()
  })

  it('fragt danach einmal nach den Absagen', async () => {
    const guests: Partial<Item> = {
      isOrganizer: true,
      attendees: [{ name: '', email: 'vera@example.com', status: 'pending' }],
    }
    await start({ items: group([13, 14], guests) })
    await choose('t13', 'Löschen')
    await answer('linked')

    expect(app.text('.dlg h2')).toContain('2 Termine')
    await answer('silent')
    expect(days()).toEqual([])
  })

  it('fragt bei einem Vorkommen einer Serie nach «Nur dieser» noch nach dem Umfang', async () => {
    const [first, ...rest] = group([13, 14])
    const occurrence = { ...first, isSeries: true, recurrenceId: '20270113T090000' } as Item
    await start({ items: [occurrence, ...rest] })
    await choose('t13', 'Löschen')
    expect(texts('.dlg .lktimes li')).toEqual(['Do. 14. Januar, 09:00–10:00'])
    await answer('this')

    expect(app.text('.dlg h2')).toBe('Dieser Eintrag wiederholt sich')
    await answer('cancel')
    expect(days()).toEqual([13, 14])
  })

  it('fragt nicht, wenn kein anderer mehr dazugehört', async () => {
    await start({ items: group([13]) })
    await choose('t13', 'Löschen')
    expect(app.$('.dlg')).toBeNull()
    expect(days()).toEqual([])
  })

  it('löscht nichts, wenn sich die Gruppe nicht lesen lässt', async () => {
    await start()
    app.source.getLinked = () => Promise.reject(new Error('Kalender weg'))
    await choose('t13', 'Löschen')

    expect(app.text('.toast.bad .msg')).toContain('Kalender weg')
    expect(days()).toEqual([13, 14, 27])
  })
})

describe('Verschieben weist auf die anderen hin (K16.3)', () => {
  const others = () => texts('.toast .tl li')

  it('verschiebt nur den einen und nennt die anderen mit Datum und Zeit', async () => {
    await start()
    await choose('t13', 'Nächste Woche, 08:00')

    expect(app.$('.dlg')).toBeNull()
    expect(days()).toEqual([14, 18, 27])
    expect(toast()).toContain('Mo. 18. Januar')
    expect(app.text('.toast .tl')).toContain('Diese verknüpften Termine bleiben unverändert:')
    expect(others()).toEqual(['Do. 14. Januar, 09:00–10:00', 'Mi. 27. Januar, 09:00–10:00'])
    expect(texts('.toast button')).toEqual(['Rückgängig', 'Anzeigen'])

    await app.click('.toast [data-act="undo"]')
    expect(days()).toEqual([13, 14, 27])
  })

  it('zeigt mit «Anzeigen» den verschobenen Termin mit der Lasche «Verknüpft»', async () => {
    await start()
    await choose('t13', 'Nächste Woche, 08:00')
    await app.click('.toast [data-act="more"]')

    expect(app.text('.panel [role="tab"][aria-selected="true"]')).toBe('Verknüpft (3)')
    expect(app.text('.panel .lklist li.own b')).toBe('Montag, 18. Januar 2027')
  })

  it('kommt auch beim Ziehen', async () => {
    await start({ settings: { taskListShown: false } })
    const target = centerOf(el('[data-item="t14"]'))
    release(dragTo(el('[data-item="t13"]'), { x: target.x, y: target.y + 120 }))
    await app.settled()

    expect(days()).toEqual([14, 14, 27])
    expect(others()).toHaveLength(2)
  })

  it('kommt auch, wenn das seitliche Feld die Zeit ändert', async () => {
    await start()
    await openItem('t13')
    const input = el<HTMLInputElement>('.panel [data-f="startTime"]')
    input.value = '11:00'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await app.settled()
    await app.click('.panel [data-act="save"]')

    expect(others()).toHaveLength(2)
  })

  it('kommt auch beim Umzug in einen anderen Kalender', async () => {
    const calendars = [calendar(), calendar({ id: 'home', name: 'Privat' })]
    await start({ calendars })
    await openItem('t13')
    const select = el<HTMLSelectElement>('.panel [data-f="calendar"]')
    select.value = 'home'
    select.dispatchEvent(new Event('change', { bubbles: true }))
    await app.settled()
    await app.click('.panel [data-act="save"]')
    expect(texts('.dlg .lktimes li')).toHaveLength(2)
    await answer('this')

    expect(app.source.items.map(({ calendarId }) => calendarId).toSorted()).toEqual([
      'home',
      'work',
      'work',
    ])
    expect(others()).toEqual(['Do. 14. Januar, 09:00–10:00', 'Mi. 27. Januar, 09:00–10:00'])
  })

  it('nennt höchstens fünf und zählt die weiteren', async () => {
    await start({ items: group([13, 14, 15, 20, 21, 22, 27, 28]) })
    await choose('t13', 'Nächste Woche, 08:00')

    expect(others()).toHaveLength(6)
    expect(others().at(-1)).toBe('und 2 weitere')
  })

  it('kommt nicht ohne Verknüpfung und nicht, wenn die Zeit bleibt', async () => {
    await start({ items: [...group([13, 14]), ...group([12], { linkId: null })] })
    await choose('t12', 'Nächste Woche, 08:00')
    expect(toast()).toContain('Mo. 18. Januar')
    expect(app.$('.toast .tl')).toBeNull()
    expect(app.$('.toast [data-act="more"]')).toBeNull()

    await choose('t13', 'In Aufgabe umwandeln')
    expect(toast()).toContain('In Aufgabe umgewandelt')
    expect(app.$('.toast .tl')).toBeNull()
  })

  it('meldet das Verschieben auch, wenn sich die Gruppe nicht lesen lässt', async () => {
    await start()
    app.source.getLinked = () => Promise.reject(new Error('Kalender weg'))
    await choose('t13', 'Nächste Woche, 08:00')

    expect(toast()).toContain('Mo. 18. Januar')
    expect(app.$('.toast .tl')).toBeNull()
    expect(app.$('.toast.bad')).toBeNull()
  })
})
