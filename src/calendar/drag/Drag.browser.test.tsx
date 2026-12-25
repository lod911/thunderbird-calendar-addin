import { afterEach, describe, expect, it } from 'vitest'
import { calendar, item } from '../../../tests/support/items'
import {
  centerOf,
  dragTo,
  moveTo,
  type Point,
  press,
  release,
} from '../../../tests/support/pointer'
import { at, type RenderedApp, renderApp } from '../../../tests/support/render-app'
import type { Attendee } from '../../core/calendar/types'

let app: RenderedApp
afterEach(() => {
  app?.unmount()
  for (const stray of document.querySelectorAll('.ghost')) stray.remove()
  document.body.classList.remove('dragging')
})

/** So weit unter seiner Oberkante wird ein Eintrag gegriffen */
const GRAB = { x: 8, y: 6 }
const HOUR_PX = 44

/** Punkt im Raster der Woche, an dem ein bei GRAB gegriffener Block um `minute` beginnt */
function timePoint(date: string, minute: number): Point {
  const column = app.$(`.tgc[data-date="${date}"]`)
  if (!column) throw new Error(`Kein Tag ${date}`)
  const rect = column.getBoundingClientRect()
  return { x: rect.left + rect.width / 2, y: rect.top + (minute / 60) * HOUR_PX + GRAB.y }
}
const element = (selector: string): Element => {
  const found = app.$(selector)
  if (!found) throw new Error(`Nicht gefunden: ${selector}`)
  return found
}
async function drop(selector: string, to: Point): Promise<void> {
  release(dragTo(element(selector), to, GRAB))
  await app.settled()
}
/** Je Speichern: die Änderungen und die Angaben dazu */
const modifies = () => app.source.callsOf('modifyItem').map((args) => args.slice(1))
const guests: Attendee[] = [
  { name: 'Anna Muster', email: 'anna@example.org', status: 'pending' },
  { name: 'Beat Beispiel', email: 'beat@example.org', status: 'accepted' },
  { name: 'Carla Probe', email: 'carla@example.org', status: 'pending' },
]

describe('Ziehen in der Woche', () => {
  const meeting = () =>
    item({ id: 'sitzung', title: 'Sitzung', startMs: at(12, 9), endMs: at(12, 10) })

  it('zeigt beim Ziehen das Etikett und den Rahmen am Ziel', async () => {
    app = await renderApp({ items: [meeting()] })

    dragTo(element('.blk[data-item="sitzung"]'), timePoint('2027-01-14', 615), GRAB)

    expect(document.querySelector('.ghost')?.textContent).toBe('Sitzung')
    expect(document.body.classList.contains('dragging')).toBe(true)
    expect(app.text('.tgc[data-date="2027-01-14"] .pv')).toBe('10:15–11:15')
    expect(app.$('.blk[data-item="sitzung"]')?.classList.contains('dragged')).toBe(true)
  })

  it('setzt den Eintrag dort, wo losgelassen wird, und speichert im Hintergrund', async () => {
    app = await renderApp({ items: [meeting()] })

    await drop('.blk[data-item="sitzung"]', timePoint('2027-01-14', 615))

    expect(modifies()).toEqual([
      [{ isAllDay: false, startMs: at(14, 10, 15), endMs: at(14, 11, 15) }, {}],
    ])
    expect(app.$('.tgc[data-date="2027-01-14"] .blk[data-item="sitzung"] .tm')?.textContent).toBe(
      '10:15–11:15',
    )
    expect(document.querySelector('.ghost')).toBeNull()
    expect(app.$('.pv')).toBeNull()
    expect(document.body.classList.contains('dragging')).toBe(false)
  })

  it('meldet, wohin verschoben wurde, und macht es auf Wunsch rückgängig', async () => {
    app = await renderApp({ items: [meeting()] })
    await drop('.blk[data-item="sitzung"]', timePoint('2027-01-14', 615))

    expect(app.text('.toast .msg')).toBe('Verschoben auf Do. 14. Januar, 10:15–11:15')

    await app.click('.toast [data-act="undo"]')

    expect(modifies()[1]).toEqual([{ isAllDay: false, startMs: at(12, 9), endMs: at(12, 10) }, {}])
    expect(app.$('.tgc[data-date="2027-01-12"] .blk[data-item="sitzung"]')).not.toBeNull()
    expect(app.$('.toast')).toBeNull()
  })

  it('wählt einen Eintrag bei einem Klick ohne Ziehen, ohne etwas zu ändern', async () => {
    app = await renderApp({ items: [meeting()] })
    const block = element('.blk[data-item="sitzung"]')

    const point = press(block, GRAB)
    moveTo({ x: point.x + 2, y: point.y + 2 })
    release({ x: point.x + 2, y: point.y + 2 })
    await app.settled()

    expect(modifies()).toEqual([])
    expect(document.querySelector('.ghost')).toBeNull()
    expect(app.$('.blk[data-item="sitzung"]')?.classList.contains('sel')).toBe(true)
  })

  it('wählt einen fokussierten Eintrag mit Enter und mit der Leertaste wie ein Klick (V106)', async () => {
    app = await renderApp({
      items: [
        meeting(),
        item({ id: 'zahnarzt', title: 'Zahnarzt', startMs: at(14, 10), endMs: at(14, 11) }),
      ],
    })
    const key = (selector: string, pressed: string) =>
      element(selector).dispatchEvent(
        new KeyboardEvent('keydown', { key: pressed, bubbles: true, cancelable: true }),
      )

    const wasHandled = !key('.blk[data-item="sitzung"]', 'Enter')
    await app.settled()
    expect(wasHandled).toBe(true)
    expect(app.$('.blk[data-item="sitzung"]')?.classList.contains('sel')).toBe(true)

    key('.blk[data-item="zahnarzt"]', ' ')
    await app.settled()
    expect(app.$('.blk[data-item="zahnarzt"]')?.classList.contains('sel')).toBe(true)
    expect(app.$('.blk[data-item="sitzung"]')?.classList.contains('sel')).toBe(false)
  })

  it('behält auf einem Wochentag die Uhrzeit', async () => {
    app = await renderApp({ items: [meeting()] })
    const head = centerOf(element('.wkh .dh[data-date="2027-01-15"]'))

    dragTo(element('.blk[data-item="sitzung"]'), head, GRAB)
    expect(document.querySelector('.ghost')?.textContent).toBe('Sitzung · 09:00')
    expect(app.$('.wkh .dh[data-date="2027-01-15"]')?.classList.contains('dropok')).toBe(true)
    release(head)
    await app.settled()

    expect(modifies()).toEqual([[{ startMs: at(15, 9), endMs: at(15, 10) }, {}]])
    expect(app.$('.dropok')).toBeNull()
  })

  it('macht in der Zeile «ganztägig» ganztägig', async () => {
    app = await renderApp({ items: [meeting()] })
    const row = centerOf(element('.wka [data-drop="allday"][data-date="2027-01-13"]'))

    dragTo(element('.blk[data-item="sitzung"]'), row, GRAB)
    expect(document.querySelector('.ghost')?.textContent).toBe('Sitzung · ganztägig')
    release(row)
    await app.settled()

    expect(modifies()).toEqual([[{ isAllDay: true, startMs: at(13), endMs: at(14) }, {}]])
    expect(app.$('.wka .bar[data-item="sitzung"]')).not.toBeNull()
    expect(app.text('.toast .msg')).toBe('Verschoben auf Mi. 13. Januar')
  })

  it('warnt, wenn das Ziel einen anderen Termin überschneidet', async () => {
    app = await renderApp({
      items: [
        meeting(),
        item({ id: 'zahnarzt', title: 'Zahnarzt', startMs: at(14, 10), endMs: at(14, 11) }),
      ],
    })

    dragTo(element('.blk[data-item="sitzung"]'), timePoint('2027-01-14', 630), GRAB)

    expect(app.text('.pv.bad')).toBe('10:30–11:30 · überschneidet: Zahnarzt')
    // Der Rahmen schneidet in schmalen Spalten ab, das Etikett am Mauszeiger nicht (V109)
    expect(document.querySelector('.ghost')?.textContent).toBe('Sitzung · überschneidet: Zahnarzt')
    expect(app.$('.blk[data-item="zahnarzt"]')?.classList.contains('cf')).toBe(true)

    release(timePoint('2027-01-14', 630))
    await app.settled()
    expect(app.$('.blk.cf')).toBeNull()
  })

  it('macht eine Aufgabe auf der Aufgabenliste wieder ungeplant', async () => {
    app = await renderApp({
      items: [
        item({
          id: 'rueckruf',
          type: 'task',
          title: 'Rückruf',
          startMs: at(13, 11),
          endMs: at(13, 11, 30),
        }),
      ],
    })
    const list = centerOf(element('.tasks .bl[data-drop="backlog"]'))

    await drop('.blk[data-item="rueckruf"]', list)

    expect(modifies()).toEqual([[{ isAllDay: false, startMs: null, endMs: null }, {}]])
    expect(app.text('.toast .msg')).toBe('Wieder ungeplant: Rückruf')
    expect(app.$('.tasks [data-section="unscheduled"] .card[data-item="rueckruf"]')).not.toBeNull()
  })

  it('plant eine ungeplante Aufgabe, die auf eine Uhrzeit gezogen wird', async () => {
    app = await renderApp({
      items: [item({ id: 'belege', type: 'task', title: 'Belege', startMs: null, endMs: null })],
    })
    const target = timePoint('2027-01-14', 540)

    // Was nicht aus dem Raster kommt, hängt mit seiner Oberkante knapp über dem Zeiger
    await drop('.tasks .card[data-item="belege"]', { x: target.x, y: target.y - GRAB.y + 8 })

    expect(modifies()).toEqual([
      [{ isAllDay: false, startMs: at(14, 9), endMs: at(14, 9, 30) }, {}],
    ])
    expect(app.text('.toast .msg')).toBe('Geplant auf Do. 14. Januar, 09:00')
  })

  it('lässt schreibgeschützte Einträge liegen', async () => {
    app = await renderApp({ items: [{ ...meeting(), isReadOnly: true }] })

    dragTo(element('.blk[data-item="sitzung"]'), timePoint('2027-01-14', 615), GRAB)
    expect(document.querySelector('.ghost')).toBeNull()
    release(timePoint('2027-01-14', 615))
    await app.settled()

    expect(modifies()).toEqual([])
  })

  it('springt sichtbar zurück und meldet es, wenn das Speichern scheitert', async () => {
    app = await renderApp({ items: [meeting()] })
    app.source.failNextWrite('Server nicht erreichbar')

    await drop('.blk[data-item="sitzung"]', timePoint('2027-01-14', 615))

    expect(app.$('.tgc[data-date="2027-01-12"] .blk[data-item="sitzung"]')).not.toBeNull()
    expect(app.text('.toast.bad .msg')).toBe(
      '«Sitzung» liess sich nicht speichern; die Änderung ist zurückgenommen. (Server nicht erreichbar)',
    )
    expect(app.$('.toast [data-act="undo"]')).toBeNull()

    await app.click('.toast button.x')
    expect(app.$('.toast')).toBeNull()
  })

  it('bricht mit Escape ab, ohne etwas zu ändern', async () => {
    app = await renderApp({ items: [meeting()] })

    const to = dragTo(element('.blk[data-item="sitzung"]'), timePoint('2027-01-14', 615), GRAB)
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    release(to)
    await app.settled()

    expect(modifies()).toEqual([])
    expect(document.querySelector('.ghost')).toBeNull()
    expect(app.$('.pv')).toBeNull()
  })
})

describe('Ziehen in Monat und Tagesspalten', () => {
  it('verschiebt im Monat auf einen anderen Tag und behält die Uhrzeit', async () => {
    app = await renderApp({
      settings: { startView: 'month' },
      items: [item({ id: 'sitzung', title: 'Sitzung', startMs: at(12, 9), endMs: at(12, 10) })],
    })
    const cell = element('.mc[data-date="2027-01-21"]').getBoundingClientRect()

    await drop('.bar[data-item="sitzung"]', { x: cell.left + 20, y: cell.bottom - 8 })

    expect(modifies()).toEqual([[{ startMs: at(21, 9), endMs: at(21, 10) }, {}]])
    expect(app.text('.toast .msg')).toBe('Verschoben auf Do. 21. Januar, 09:00–10:00')
  })

  it('verschiebt Mehrtägiges um den Tag, an dem es gegriffen wurde', async () => {
    app = await renderApp({
      settings: { startView: 'month' },
      items: [
        item({ id: 'messe', title: 'Messe', startMs: at(12), endMs: at(15), isAllDay: true }),
      ],
    })
    const grabbed = element('.mc[data-date="2027-01-13"]').getBoundingClientRect()
    const bar = element('.bar[data-item="messe"]').getBoundingClientRect()
    const cell = element('.mc[data-date="2027-01-20"]').getBoundingClientRect()

    // Am zweiten Tag (13.) greifen und auf den 20. legen: Die Messe beginnt am 19.
    const to = dragTo(
      element('.bar[data-item="messe"]'),
      { x: cell.left + 20, y: cell.bottom - 8 },
      { x: grabbed.left + 20 - bar.left, y: 6 },
    )
    release(to)
    await app.settled()

    expect(modifies()).toEqual([[{ startMs: at(19), endMs: at(22) }, {}]])
  })

  it('kürzt einen Termin über mehrere Tage nicht, wenn er auf eine Uhrzeit gezogen wird (V107)', async () => {
    app = await renderApp({
      items: [item({ id: 'reise', title: 'Reise', startMs: at(11, 9), endMs: at(13, 17) })],
    })

    const to = dragTo(element('.bar[data-item="reise"]'), timePoint('2027-01-14', 600), GRAB)

    expect(app.text('.pv')).toBe('10:00 · 56 h')
    const frame = element('.pv') as HTMLElement
    expect(frame.style.height).toBe(`${14 * HOUR_PX - 1}px`)

    release(to)
    await app.settled()
    expect(modifies()).toEqual([[{ isAllDay: false, startMs: at(14, 10), endMs: at(16, 18) }, {}]])
  })

  it('verschiebt einen Termin über mehrere Tage im Monat um den gegriffenen Tag', async () => {
    app = await renderApp({
      settings: { startView: 'month' },
      items: [item({ id: 'reise', title: 'Reise', startMs: at(12, 9), endMs: at(14, 17) })],
    })
    const grabbed = element('.mc[data-date="2027-01-13"]').getBoundingClientRect()
    const bar = element('.bar[data-item="reise"]').getBoundingClientRect()
    const cell = element('.mc[data-date="2027-01-20"]').getBoundingClientRect()

    release(
      dragTo(
        element('.bar[data-item="reise"]'),
        { x: cell.left + 20, y: cell.bottom - 8 },
        { x: grabbed.left + 20 - bar.left, y: 6 },
      ),
    )
    await app.settled()

    expect(modifies()).toEqual([[{ startMs: at(19, 9), endMs: at(21, 17) }, {}]])
  })

  it('verschiebt in den Tagesspalten auf einen anderen Tag', async () => {
    app = await renderApp({
      settings: { startView: 'dayColumns' },
      items: [item({ id: 'sitzung', title: 'Sitzung', startMs: at(12, 9), endMs: at(12, 10) })],
    })
    const list = element('.dl[data-date="2027-01-15"]').getBoundingClientRect()

    await drop('.card[data-item="sitzung"]', { x: list.left + 30, y: list.top + 60 })

    expect(modifies()).toEqual([[{ startMs: at(15, 9), endMs: at(15, 10) }, {}]])
  })
})

describe('Fragen vor dem Speichern', () => {
  const invited = (fields: Parameters<typeof item>[0] = {}) =>
    item({
      id: 'sitzung',
      title: 'Sitzung',
      startMs: at(12, 9),
      endMs: at(12, 10),
      isOrganizer: true,
      attendees: guests,
      ...fields,
    })
  const buttons = () => app.$$('.dlg .acts button').map((el: Element) => el.textContent)

  it('fragt beim Verschieben eines Termins mit Eingeladenen, ob sie eine Mail bekommen', async () => {
    app = await renderApp({ items: [invited()] })

    await drop('.blk[data-item="sitzung"]', timePoint('2027-01-14', 615))

    expect(modifies()).toEqual([])
    expect(app.text('.dlg h2')).toBe('Eingeladene benachrichtigen?')
    expect(app.text('.dlg p')).toBe(
      'Du hast zu «Sitzung» 3 Personen eingeladen. Sollen sie eine Mail mit der Änderung erhalten?',
    )
    expect(buttons()).toEqual(['Abbrechen', 'Nicht benachrichtigen', 'Benachrichtigen'])
    expect(document.activeElement?.textContent).toBe('Benachrichtigen')
    // Der Eintrag steht schon am neuen Ort, gestrichelt
    expect(
      app.$('.tgc[data-date="2027-01-14"] .blk[data-item="sitzung"]')?.classList.contains('pend'),
    ).toBe(true)
  })

  it('verschickt mit «Benachrichtigen» und bietet danach kein Rückgängig', async () => {
    app = await renderApp({ items: [invited()] })
    await drop('.blk[data-item="sitzung"]', timePoint('2027-01-14', 615))

    await app.click('.dlg [data-answer="notify"]')

    expect(modifies()).toEqual([
      [{ isAllDay: false, startMs: at(14, 10, 15), endMs: at(14, 11, 15) }, { notify: true }],
    ])
    expect(app.$('.dlg')).toBeNull()
    expect(app.text('.toast .msg')).toBe(
      'Verschoben auf Do. 14. Januar, 10:15–11:15 · Eingeladene benachrichtigt',
    )
    expect(app.$('.toast [data-act="undo"]')).toBeNull()
    expect(app.$('.blk.pend')).toBeNull()
  })

  it('speichert mit «Nicht benachrichtigen» still und lässt sich rückgängig machen', async () => {
    app = await renderApp({ items: [invited()] })
    await drop('.blk[data-item="sitzung"]', timePoint('2027-01-14', 615))

    await app.click('.dlg [data-answer="silent"]')

    expect(modifies()[0]?.[1]).toEqual({ notify: false })
    expect(app.text('.toast .msg')).toBe('Verschoben auf Do. 14. Januar, 10:15–11:15')
    expect(app.$('.toast [data-act="undo"]')).not.toBeNull()
  })

  it('lässt den Eintrag mit «Abbrechen» oder Escape zurückspringen', async () => {
    app = await renderApp({ items: [invited()] })
    await drop('.blk[data-item="sitzung"]', timePoint('2027-01-14', 615))

    await app.click('.dlg [data-answer="cancel"]')

    expect(modifies()).toEqual([])
    expect(app.$('.tgc[data-date="2027-01-12"] .blk[data-item="sitzung"]')).not.toBeNull()
    expect(app.$('.toast')).toBeNull()

    await drop('.blk[data-item="sitzung"]', timePoint('2027-01-14', 615))
    element('.dlg').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await app.settled()

    expect(app.$('.dlg')).toBeNull()
    expect(modifies()).toEqual([])
  })

  it('fragt nicht, wenn der User selbst nur eingeladen ist', async () => {
    app = await renderApp({ items: [invited({ isOrganizer: false, isInvitation: true })] })

    await drop('.blk[data-item="sitzung"]', timePoint('2027-01-14', 615))

    expect(app.$('.dlg')).toBeNull()
    expect(modifies()[0]?.[1]).toEqual({})
  })

  it('sagt bei Kalendern, deren Server selbst benachrichtigt, dass das geschieht', async () => {
    app = await renderApp({
      calendars: [calendar({ id: 'work', name: 'Firma', notifiesAttendees: true })],
      items: [invited()],
    })
    await drop('.blk[data-item="sitzung"]', timePoint('2027-01-14', 615))

    expect(app.text('.dlg h2')).toBe('Eingeladene werden benachrichtigt')
    expect(app.text('.dlg p')).toBe(
      'Der Server von «Firma» verschickt die Änderung selbst an die 3 Eingeladenen. ' +
        'Das lässt sich hier nicht abwählen.',
    )
    expect(buttons()).toEqual(['Abbrechen', 'Speichern'])

    await app.click('.dlg [data-answer="save"]')

    expect(modifies()[0]?.[1]).toEqual({})
    expect(app.text('.toast .msg')).toContain('· Eingeladene benachrichtigt')
    expect(app.$('.toast [data-act="undo"]')).toBeNull()
  })

  it('fragt bei einem Vorkommen einer Serie, was geändert werden soll', async () => {
    app = await renderApp({
      items: [item({ id: 'standup', title: 'Stand-up', recurrenceId: 'r1', isSeries: true })],
    })
    await drop('.blk[data-item="standup"]', timePoint('2027-01-14', 615))

    expect(app.text('.dlg h2')).toBe('Dieser Eintrag wiederholt sich')
    expect(app.text('.dlg p')).toBe('Was soll geändert werden?')
    expect(buttons()).toEqual(['Abbrechen', 'Alle Vorkommen', 'Nur dieses Vorkommen'])
    expect(document.activeElement?.textContent).toBe('Nur dieses Vorkommen')

    await app.click('.dlg [data-answer="this"]')

    expect(modifies()[0]?.[1]).toEqual({ scope: 'this' })
  })

  it('ändert mit «Alle Vorkommen» die ganze Serie', async () => {
    app = await renderApp({
      items: [item({ id: 'standup', title: 'Stand-up', recurrenceId: 'r1', isSeries: true })],
    })
    await drop('.blk[data-item="standup"]', timePoint('2027-01-14', 615))

    await app.click('.dlg [data-answer="all"]')

    expect(modifies()[0]?.[1]).toEqual({ scope: 'all' })
  })

  it('stellt bei einer Serie mit Eingeladenen beide Fragen in einem Dialog', async () => {
    app = await renderApp({ items: [invited({ recurrenceId: 'r1', isSeries: true })] })
    await drop('.blk[data-item="sitzung"]', timePoint('2027-01-14', 615))

    expect(app.$$('.dlg').length).toBe(1)
    expect(app.text('.dlg h2')).toBe('Eingeladene benachrichtigen?')
    const options = app.$$('.dlg .opts input[type="radio"]') as HTMLInputElement[]
    expect(options.map((option) => [option.value, option.checked])).toEqual([
      ['this', true],
      ['all', false],
    ])
    expect(app.$$('.dlg .opts label').map((el: Element) => el.textContent)).toEqual([
      'Nur dieses Vorkommen',
      'Alle Vorkommen',
    ])

    options[1]?.click()
    await app.click('.dlg [data-answer="notify"]')

    expect(modifies()[0]?.[1]).toEqual({ scope: 'all', notify: true })
  })
})
