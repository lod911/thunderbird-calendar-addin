import { afterEach, describe, expect, it } from 'vitest'
import { userEvent } from 'vitest/browser'
import { calendar, item } from '../../../tests/support/items'
import { at, type RenderedApp, renderApp } from '../../../tests/support/render-app'

let app: RenderedApp
afterEach(() => app?.unmount())

const element = <T extends HTMLElement = HTMLElement>(selector: string): T => {
  const found = app.$<T>(selector)
  if (!found) throw new Error(`Nicht gefunden: ${selector}`)
  return found
}
const entry = (id: string) => element(`[data-item="${id}"]`)
/** Rechtsklick; liefert, ob das Menü des Browsers unterdrückt wurde */
async function rightClick(target: Element, x = 300, y = 200): Promise<boolean> {
  const event = new MouseEvent('contextmenu', {
    bubbles: true,
    cancelable: true,
    clientX: x,
    clientY: y,
  })
  target.dispatchEvent(event)
  await app.settled()
  return event.defaultPrevented
}
const lines = () => app.$$<HTMLElement>('.ctx [role="menuitem"]').map((line) => line.textContent)
async function choose(label: string): Promise<void> {
  const line = app.$$<HTMLElement>('.ctx [role="menuitem"]').find((l) => l.textContent === label)
  if (!line) throw new Error(`Kein Befehl «${label}»`)
  line.click()
  await app.settled()
}
const calls = (name: string) => app.source.callsOf(name)
const toast = () => app.text('.toast .msg')

const meeting = () =>
  item({ id: 'sitzung', title: 'Sitzung', startMs: at(12, 9), endMs: at(12, 10) })
const chore = (fields = {}) =>
  item({
    id: 'belege',
    type: 'task',
    title: 'Belege',
    startMs: at(12, 8),
    endMs: at(12, 8, 30),
    ...fields,
  })

describe('Rechtsklick-Menü am Eintrag (K3.4, V36)', () => {
  it('öffnet am Eintrag ein Menü statt des Menüs des Browsers', async () => {
    app = await renderApp({ items: [meeting(), chore()] })

    expect(await rightClick(entry('belege'))).toBe(true)

    const menu = element('.ctx')
    expect(menu.getAttribute('role')).toBe('menu')
    expect(menu.getAttribute('aria-label')).toBe('Aufgabe «Belege»')
    expect(app.text('.ctx .lb')).toBe('Aufgabe «Belege»')
    expect(app.$$('.ctx .lb').map((label) => label.textContent)).toEqual([
      'Aufgabe «Belege»',
      'Verschieben auf',
    ])
    expect(lines()).toEqual([
      'In Termin umwandeln',
      'Erledigt',
      'Nächster Tag, 08:00',
      'In 3 Tagen, 08:00',
      'Nächste Woche, 08:00',
      'Bearbeiten …',
      'Duplizieren …',
      'Löschen',
    ])
    expect(document.activeElement?.textContent).toBe('In Termin umwandeln')
    expect(entry('belege').classList.contains('sel')).toBe(true)
  })

  it('lässt das Menü des Browsers ausserhalb der Einträge in Ruhe', async () => {
    app = await renderApp({ items: [meeting()] })

    expect(await rightClick(element('.tb'))).toBe(false)
    expect(app.$('.ctx')).toBeNull()
  })

  it('wandelt eine Aufgabe in einen Termin um; «Rückgängig» macht sie wieder zur Aufgabe', async () => {
    app = await renderApp({ items: [chore()] })
    await rightClick(entry('belege'))

    await choose('In Termin umwandeln')

    expect(app.$('.ctx')).toBeNull()
    expect(calls('moveItem')).toEqual([
      [{ calendarId: 'work', id: 'belege', recurrenceId: null }, { type: 'event' }, {}, {}],
    ])
    expect(toast()).toBe('In Termin umgewandelt: Belege · Di. 12. Januar, 08:00–08:30')

    await app.click('.toast [data-act="undo"]')
    expect(calls('restoreItem')).toHaveLength(1)
    expect(app.source.items.map(({ id, type }) => [id, type])).toEqual([['belege', 'task']])
  })

  it('wandelt einen Termin in eine Aufgabe um', async () => {
    app = await renderApp({ items: [meeting()] })
    await rightClick(entry('sitzung'))
    expect(lines()[0]).toBe('In Aufgabe umwandeln')

    await choose('In Aufgabe umwandeln')

    expect(calls('moveItem')[0]?.slice(1)).toEqual([{ type: 'task' }, {}, {}])
    expect(toast()).toBe('In Aufgabe umgewandelt: Sitzung · Di. 12. Januar, 09:00')
  })

  it('hakt eine Aufgabe ab und öffnet sie wieder', async () => {
    // Erledigtes bliebe sonst nicht in der Woche stehen (K8.4)
    app = await renderApp({ items: [chore()], settings: { completedShown: true } })
    await rightClick(entry('belege'))

    await choose('Erledigt')
    expect(calls('modifyItem')[0]?.[1]).toEqual({ isCompleted: true })

    await rightClick(entry('belege'))
    expect(lines()[1]).toBe('Wieder offen')
  })

  it('verschiebt auf die nächste Woche, auf die Zeit aus «Neue Aufgabe beginnt» (V126)', async () => {
    app = await renderApp({ items: [meeting()] })
    await rightClick(entry('sitzung'))

    await choose('Nächste Woche, 08:00')

    expect(calls('modifyItem')[0]?.[1]).toEqual({ startMs: at(18, 8), endMs: at(18, 9) })
    expect(toast()).toBe('Verschoben auf Mo. 18. Januar, 08:00–09:00')
  })

  it('sagt beim Umwandeln eines Vorkommens einer Serie, dass es alle trifft (V130)', async () => {
    app = await renderApp({
      items: [{ ...meeting(), isSeries: true, recurrenceId: String(at(12, 9)) }],
    })
    await rightClick(entry('sitzung'))

    await choose('In Aufgabe umwandeln')

    expect(toast()).toBe('In Aufgabe umgewandelt: Sitzung · Di. 12. Januar, 09:00 · alle Vorkommen')
  })

  it('fragt beim Umwandeln nach dem Kalender, in dem der Termin liegt (V130)', async () => {
    // Der Termin liegt in einem Kalender ohne Absenderadresse; die Aufgabe käme nach «Arbeit»
    app = await renderApp({
      calendars: [
        calendar(),
        calendar({ id: 'events', name: 'Nur Termine', supportsTasks: false, hasSender: false }),
      ],
      items: [
        {
          ...meeting(),
          calendarId: 'events',
          isOrganizer: true,
          attendees: [{ name: 'Anna Muster', email: 'anna@example.org', status: 'pending' }],
        },
      ],
    })
    await rightClick(entry('sitzung'))

    await choose('In Aufgabe umwandeln')

    // Ohne Absender kann keine Absage hinaus: also keine Frage
    expect(app.$('[role="dialog"]')).toBeNull()
    expect(calls('moveItem')[0]?.[1]).toEqual({ type: 'task', calendarId: 'work' })
  })

  it('öffnet mit «Bearbeiten …» das seitliche Feld', async () => {
    app = await renderApp({ items: [meeting()] })
    await rightClick(entry('sitzung'))

    await choose('Bearbeiten …')

    expect(app.$('.ctx')).toBeNull()
    expect(element<HTMLInputElement>('.panel [data-f="title"]').value).toBe('Sitzung')
  })

  it('zeigt mit «Duplizieren …» das Duplikat im seitlichen Feld, ohne es zu schreiben (K9.5)', async () => {
    app = await renderApp({
      items: [{ ...meeting(), location: 'Sitzungszimmer 2', descriptionText: 'Traktanden' }],
    })
    await rightClick(entry('sitzung'))

    await choose('Duplizieren …')

    // Unverändert, ohne Zusatz im Titel; geschrieben ist noch nichts
    expect(element<HTMLInputElement>('.panel [data-f="title"]').value).toBe('Sitzung')
    expect(element<HTMLInputElement>('.panel [data-f="location"]').value).toBe('Sitzungszimmer 2')
    expect(element<HTMLInputElement>('.panel [data-f="startTime"]').value).toBe('09:00')
    expect(calls('addItem')).toEqual([])
    expect(app.$$('[data-item="sitzung"]').length).toBe(1)
    // Ein neuer Eintrag: Löschen und nochmals Duplizieren gibt es erst nach dem Speichern
    expect(app.$('.panel [data-act="delete"]')).toBeNull()
    expect(app.$('.panel [data-act="duplicate"]')).toBeNull()

    await app.click('.panel [data-act="save"]')

    expect(calls('addItem')[0]?.[0]).toMatchObject({
      type: 'event',
      title: 'Sitzung',
      calendarId: 'work',
      startMs: at(12, 9),
      endMs: at(12, 10),
      location: 'Sitzungszimmer 2',
      descriptionText: 'Traktanden',
    })
    expect(calls('modifyItem')).toEqual([])
  })

  it('löscht den Eintrag mit «Löschen» und bietet «Rückgängig» an (K9.4)', async () => {
    app = await renderApp({ items: [meeting()] })
    await rightClick(entry('sitzung'))

    await choose('Löschen')

    expect(calls('deleteItem')[0]?.[0]).toMatchObject({ id: 'sitzung' })
    expect(toast()).toBe('Gelöscht: Sitzung')
    expect(app.$('[data-item="sitzung"]')).toBeNull()
    expect(app.text('.toast [data-act="undo"]')).toBe('Rückgängig')
  })

  it('zeigt einen schreibgeschützten Eintrag nur an', async () => {
    app = await renderApp({ items: [{ ...meeting(), isReadOnly: true }] })
    await rightClick(entry('sitzung'))

    expect(lines()).toEqual(['Anzeigen …'])
  })

  it('lässt sich mit den Pfeiltasten bedienen und mit Escape schliessen', async () => {
    app = await renderApp({ items: [chore()] })
    entry('belege').focus()
    await rightClick(entry('belege'))

    await userEvent.keyboard('{ArrowDown}')
    expect(document.activeElement?.textContent).toBe('Erledigt')
    await userEvent.keyboard('{ArrowUp}{ArrowUp}')
    expect(document.activeElement?.textContent).toBe('Löschen')
    await userEvent.keyboard('{Home}')
    expect(document.activeElement?.textContent).toBe('In Termin umwandeln')

    await userEvent.keyboard('{Escape}')
    await app.settled()
    expect(app.$('.ctx')).toBeNull()
    expect(document.activeElement).toBe(entry('belege'))
    expect(calls('moveItem')).toEqual([])
  })

  it('schliesst bei einem Klick daneben und bleibt im Fenster', async () => {
    app = await renderApp({ items: [chore()] })
    await rightClick(entry('belege'), window.innerWidth - 5, window.innerHeight - 5)

    const box = element('.ctx').getBoundingClientRect()
    expect(box.right).toBeLessThanOrEqual(window.innerWidth)
    expect(box.bottom).toBeLessThanOrEqual(window.innerHeight)

    element('.tb').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    await app.settled()
    expect(app.$('.ctx')).toBeNull()
  })

  it('plant eine ungeplante Aufgabe aus der Liste links ein', async () => {
    app = await renderApp({ items: [chore({ startMs: null, endMs: null })] })
    await rightClick(element('.tasks [data-item="belege"]'))

    await choose('Nächster Tag, 08:00')

    expect(calls('modifyItem')[0]?.[1]).toEqual({ startMs: at(13, 8), endMs: at(13, 8, 30) })
    expect(toast()).toBe('Geplant auf Mi. 13. Januar, 08:00')
  })
})
