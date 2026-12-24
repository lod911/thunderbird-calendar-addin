import { afterEach, describe, expect, it } from 'vitest'
import { calendar, item } from '../../../tests/support/items'
import { centerOf, dragTo, press, release } from '../../../tests/support/pointer'
import { at, type RenderedApp, renderApp } from '../../../tests/support/render-app'

let app: RenderedApp
afterEach(() => {
  app?.unmount()
  for (const stray of document.querySelectorAll('.ghost')) stray.remove()
  document.body.classList.remove('dragging')
})

const element = <T extends HTMLElement = HTMLElement>(selector: string): T => {
  const found = app.$<T>(selector)
  if (!found) throw new Error(`Nicht gefunden: ${selector}`)
  return found
}
const field = <T extends HTMLElement = HTMLInputElement>(name: string): T =>
  element<T>(`.panel [data-f="${name}"]`)
const has = (name: string) => app.$(`.panel [data-f="${name}"]`) !== null
async function type(name: string, value: string): Promise<void> {
  const input = field(name)
  input.focus()
  input.value = value
  input.dispatchEvent(new InputEvent('input', { bubbles: true }))
  await app.settled()
}
async function choose(name: string, value: string): Promise<void> {
  const select = field<HTMLSelectElement>(name)
  select.value = value
  select.dispatchEvent(new Event('change', { bubbles: true }))
  await app.settled()
}
async function open(id: string): Promise<void> {
  release(press(element(`[data-item="${id}"]`)))
  await app.settled()
}
const act = (name: string) => app.click(`.panel [data-act="${name}"]`)
const options = (name: string) =>
  [...field<HTMLSelectElement>(name).options].map((option) => option.textContent)
const calls = (name: string) => app.source.callsOf(name)
const toast = () => app.text('.toast .msg')
const footer = () => app.$$('.panel .pf button').map((button) => button.textContent)

const meeting = () =>
  item({ id: 'sitzung', title: 'Sitzung', startMs: at(12, 9), endMs: at(12, 10), location: 'A1' })
const client = () =>
  item({ id: 'kunde', title: 'Kundentermin', startMs: at(13, 10), endMs: at(13, 11) })
const chore = () =>
  item({ id: 'belege', type: 'task', title: 'Belege', startMs: at(12, 8), endMs: at(12, 8, 30) })
const calendars = () => [
  calendar(),
  calendar({ id: 'home', name: 'Privat', type: 'caldav', color: '#1a7f37' }),
  calendar({ id: 'holidays', name: 'Feiertage', type: 'ics', isReadOnly: true }),
]

describe('Neuer Eintrag im seitlichen Feld (E4)', () => {
  it('öffnet mit «Neuer Termin» ein Feld mit dem Standard: nächster Tag, ganztägig', async () => {
    app = await renderApp({ calendars: calendars() })
    expect(app.$('.panel')).toBeNull()

    await app.click('.tb [data-act="new-event"]')

    expect(element('.panel').getAttribute('aria-label')).toBe('Termin bearbeiten')
    expect(app.text('.panel .ph .seg [aria-pressed="true"]')).toBe('Termin')
    expect(field('title').placeholder).toBe('Titel des Termins')
    expect(document.activeElement).toBe(field('title'))
    expect(options('calendar')).toEqual(['Arbeit (lokal)', 'Privat (CalDAV)'])
    expect(field('start').textContent).toBe('Mi. 13. Januar 2027')
    expect(field('start').title).toBe('Im Kalender wählen, mit Blick auf deine Termine')
    expect(field('end').textContent).toBe('Mi. 13. Januar 2027')
    expect(field('allDay').checked).toBe(true)
    expect(has('startTime')).toBe(false)
    expect(footer()).toEqual(['Speichern', 'Abbrechen'])
  })

  it('verlangt einen Titel, bevor es speichert', async () => {
    app = await renderApp()
    await app.click('.tb [data-act="new-event"]')

    await act('save')

    expect(app.text('.panel .err')).toBe('Bitte einen Titel eingeben, dann speichern.')
    expect(document.activeElement).toBe(field('title'))
    expect(calls('addItem')).toEqual([])
  })

  it('legt den Termin an, meldet es und nimmt ihn mit «Rückgängig» wieder weg', async () => {
    app = await renderApp()
    await app.click('.tb [data-act="new-event"]')
    await type('title', ' Offsite ')

    await act('save')

    expect(calls('addItem')).toEqual([
      [
        {
          calendarId: 'work',
          type: 'event',
          title: 'Offsite',
          startMs: at(13),
          endMs: at(14),
          isAllDay: true,
          reminders: [{ minutesBefore: 30 }],
        },
        {},
      ],
    ])
    expect(app.$('.panel')).toBeNull()
    expect(toast()).toBe('Termin gespeichert in «Arbeit»: Mi. 13. Januar')

    await app.click('.toast [data-act="undo"]')
    expect(calls('deleteItem')).toHaveLength(1)
    expect(app.source.items).toEqual([])
  })

  it('gibt einer neuen Aufgabe die Standardzeit und eine Dauer', async () => {
    app = await renderApp()

    await app.click('.tb [data-act="new-task"]')

    expect(element('.panel').getAttribute('aria-label')).toBe('Aufgabe bearbeiten')
    expect(field('title').placeholder).toBe('Was ist zu tun?')
    expect(field('startTime').value).toBe('08:00')
    expect(field<HTMLSelectElement>('estimate').value).toBe('30')
    expect(options('estimate')).toEqual(['15 Min', '30 Min', '45 Min', '1 h', '1 h 30', '2 h'])
    expect(has('location')).toBe(false)
    expect(has('attendees')).toBe(false)
  })

  it('wechselt beim unberührten Entwurf mit der Art auch auf deren Standardzeit', async () => {
    app = await renderApp()
    await app.click('.tb [data-act="new-event"]')
    await type('title', 'Offerte')

    await app.click('.panel .ph [data-type="task"]')

    expect(field('title').value).toBe('Offerte')
    expect(field('allDay').checked).toBe(false)
    expect(field('startTime').value).toBe('08:00')
  })

  it('legt eine Aufgabe ohne Datum an', async () => {
    app = await renderApp()
    await app.click('.tb [data-act="new-task"]')
    await type('title', 'Belege sortieren')

    field('noDate').click()
    await app.settled()
    expect(has('startTime')).toBe(false)
    expect(field('start').textContent).toBe('Datum wählen …')
    await act('save')

    expect(calls('addItem')[0]?.[0]).toEqual({
      calendarId: 'work',
      type: 'task',
      title: 'Belege sortieren',
      startMs: null,
      endMs: null,
      isAllDay: false,
    })
    expect(toast()).toBe('Aufgabe gespeichert in «Arbeit»: ungeplant')
  })

  it('fragt bei einem Termin mit Teilnehmern, ob die Einladung hinausgehen soll', async () => {
    app = await renderApp()
    await app.click('.tb [data-act="new-event"]')
    await type('title', 'Offsite')
    await type('attendees', 'anna@example.org; Beat@example.org')

    await act('save')
    expect(app.text('.dlg h2')).toBe('Eingeladene benachrichtigen?')
    expect(calls('addItem')).toEqual([])
    await app.click('.dlg [data-answer="notify"]')

    expect(calls('addItem')[0]).toMatchObject([
      {
        attendees: [
          { name: '', email: 'anna@example.org', status: 'pending' },
          { name: '', email: 'beat@example.org', status: 'pending' },
        ],
      },
      { notify: true },
    ])
    expect(toast()).toBe(
      'Termin gespeichert in «Arbeit»: Mi. 13. Januar · Eingeladene benachrichtigt',
    )
    expect(app.$('.toast [data-act="undo"]')).toBeNull()
  })

  it('sagt, wenn der Kalender keine Absenderadresse hat, und fragt dann nicht (V123)', async () => {
    app = await renderApp({
      calendars: [calendar({ hasSender: false }), calendar({ id: 'home', name: 'Privat' })],
    })
    await app.click('.tb [data-act="new-event"]')
    await type('title', 'Offsite')
    const note = () => app.text('.panel [data-note="no-sender"]')
    expect(note()).toBe('')

    await type('attendees', 'anna@example.org')
    expect(note()).toBe(
      'Für «Arbeit» ist keine Absenderadresse eingerichtet. Eingeladene erhalten keine Mitteilung.',
    )

    await choose('calendar', 'home')
    expect(note()).toBe('')

    await choose('calendar', 'work')
    await act('save')
    expect(app.$('.dlg')).toBeNull()
    expect(calls('addItem')[0]?.[1]).toEqual({})
  })

  it('nimmt eine unvollständige Adresse nicht an', async () => {
    app = await renderApp()
    await app.click('.tb [data-act="new-event"]')
    await type('title', 'Offsite')
    await type('attendees', 'anna@example.org, beat')

    await act('save')

    expect(app.text('.panel .err')).toBe('Diese Adresse ist unvollständig: beat')
    expect(calls('addItem')).toEqual([])
  })
})

describe('Bestehenden Eintrag im seitlichen Feld bearbeiten', () => {
  it('öffnet mit einem Klick auf den Eintrag und zeigt dessen Angaben', async () => {
    app = await renderApp({ items: [meeting()] })

    await open('sitzung')

    expect(field('title').value).toBe('Sitzung')
    expect(field('start').textContent).toBe('Di. 12. Januar 2027')
    expect(field('startTime').value).toBe('09:00')
    expect(field('endTime').value).toBe('10:00')
    expect(field('allDay').checked).toBe(false)
    expect(field('location').value).toBe('A1')
    expect(footer()).toEqual(['Speichern', 'Abbrechen', 'Löschen'])
  })

  it('speichert nur, was sich geändert hat', async () => {
    app = await renderApp({ items: [meeting()] })
    await open('sitzung')
    await type('title', 'Sitzung, neu')
    await type('startTime', '11:00')
    await choose('reminder', '15')

    await act('save')

    expect(calls('modifyItem')).toEqual([
      [
        { calendarId: 'work', id: 'sitzung', recurrenceId: null },
        {
          title: 'Sitzung, neu',
          startMs: at(12, 11),
          endMs: at(12, 12),
          reminders: [{ minutesBefore: 15 }],
        },
        {},
      ],
    ])
    expect(toast()).toBe('Termin gespeichert in «Arbeit»: Di. 12. Januar, 11:00–12:00')
    expect(app.$('.panel')).toBeNull()

    await app.click('.toast [data-act="undo"]')
    expect(calls('modifyItem')[1]?.[1]).toEqual({
      title: 'Sitzung',
      startMs: at(12, 9),
      endMs: at(12, 10),
      reminders: [],
    })
  })

  it('schliesst ohne Speichern mit «Abbrechen», «Schliessen» und Escape', async () => {
    app = await renderApp({ items: [meeting()] })
    for (const close of [
      () => act('cancel'),
      () => act('close'),
      async () => {
        field('title').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
        await app.settled()
      },
    ]) {
      await open('sitzung')
      await type('title', 'Verworfen')
      await close()
      expect(app.$('.panel')).toBeNull()
    }
    expect(calls('modifyItem')).toEqual([])
  })

  it('schliesst ohne Meldung, wenn nichts geändert wurde', async () => {
    app = await renderApp({ items: [meeting()] })
    await open('sitzung')

    await act('save')

    expect(app.$('.panel')).toBeNull()
    expect(calls('modifyItem')).toEqual([])
    expect(app.$('.toast')).toBeNull()
  })

  it('verschiebt mit den drei Knöpfen den Tag und behält die Uhrzeit (E20)', async () => {
    app = await renderApp({ items: [meeting()] })
    await open('sitzung')
    expect(app.$$('.panel [data-shift]').map((button) => button.textContent)).toEqual([
      'Nächster Tag',
      'In 3 Tagen',
      'Nächste Woche',
    ])

    await app.click('.panel [data-shift="next"]')
    expect(field('start').textContent).toBe('Mi. 13. Januar 2027')
    await app.click('.panel [data-shift="week"]')
    expect(field('start').textContent).toBe('Mo. 18. Januar 2027')
    expect(field('startTime').value).toBe('09:00')
  })

  it('warnt, wenn sich der Termin mit einem anderen überschneidet (E5)', async () => {
    app = await renderApp({ items: [meeting(), client()] })
    await open('sitzung')
    expect(app.$('.panel .dayp.warn')).toBeNull()

    await app.click('.panel [data-shift="next"]')
    await type('startTime', '10:30')

    expect(app.text('.panel .dayp.warn')).toBe('Überschneidet sich mit Kundentermin (10:00–11:00)')
  })

  it('wählt das Datum im Overlay «Wann?»', async () => {
    app = await renderApp({ items: [meeting()] })
    await open('sitzung')

    field('start').click()
    await app.settled()
    expect(app.text('.pick .pkh b')).toBe('Wann?')
    expect(app.text('.pick .pkh .what')).toBe('Termin «Sitzung» · 1 h')
    await app.click('.pick [data-pick="cancel"]')
    expect(app.$('.pick')).toBeNull()
    expect(field('start').textContent).toBe('Di. 12. Januar 2027')
  })

  it('macht ganztägig und zeigt dann den letzten Tag', async () => {
    app = await renderApp({ items: [meeting()] })
    await open('sitzung')

    field('allDay').click()
    await app.settled()
    expect(has('startTime')).toBe(false)
    expect(field('end').textContent).toBe('Di. 12. Januar 2027')
    await act('save')

    expect(calls('modifyItem')[0]?.[1]).toEqual({
      startMs: at(12),
      endMs: at(13),
      isAllDay: true,
    })
  })

  it('löscht und stellt mit «Rückgängig» den ganzen Eintrag wieder her', async () => {
    app = await renderApp({ items: [meeting()] })
    await open('sitzung')

    await act('delete')

    expect(app.$('.panel')).toBeNull()
    expect(calls('deleteItem')).toHaveLength(1)
    expect(toast()).toBe('Gelöscht: Sitzung')
    await app.click('.toast [data-act="undo"]')
    expect(calls('restoreItem')).toEqual([
      [{ calendarId: 'work', id: 'sitzung', recurrenceId: null }],
    ])
    expect(app.$('[data-item="sitzung"]')).not.toBeNull()
  })

  it('hakt eine Aufgabe aus dem Feld ab', async () => {
    app = await renderApp({ items: [chore()] })
    await open('belege')
    expect(footer()).toEqual(['Speichern', 'Abbrechen', 'Erledigt', 'Löschen'])

    await act('done')

    expect(calls('modifyItem')[0]?.[1]).toEqual({ isCompleted: true })
    expect(app.$('.panel')).toBeNull()
    expect(toast()).toBe('Erledigt: Belege')
  })

  it('speichert mit «Erledigt» auch, was im Feld geändert wurde, in einem Auftrag (V128)', async () => {
    app = await renderApp({ items: [chore()] })
    await open('belege')
    await type('title', 'Belege sortieren')

    await act('done')

    expect(calls('modifyItem')).toHaveLength(1)
    expect(calls('modifyItem')[0]?.[1]).toEqual({ title: 'Belege sortieren', isCompleted: true })
    expect(app.$('.panel')).toBeNull()
    expect(toast()).toBe('Erledigt: Belege sortieren')

    // Ein «Rückgängig» nimmt beides zurück
    await app.click('.toast [data-act="undo"]')
    expect(calls('modifyItem')).toHaveLength(2)
    expect(calls('modifyItem')[1]?.[1]).toMatchObject({ title: 'Belege', isCompleted: false })
  })

  it('hakt ohne Titel nicht ab, sondern zeigt den Hinweis wie beim Speichern (V128)', async () => {
    app = await renderApp({ items: [chore()] })
    await open('belege')
    await type('title', '')

    await act('done')

    expect(calls('modifyItem')).toHaveLength(0)
    expect(app.$('.panel')).not.toBeNull()
    expect(app.text('.panel .err')).toBe('Bitte einen Titel eingeben, dann speichern.')
  })

  it('zeigt einen schreibgeschützten Eintrag nur an (V73)', async () => {
    app = await renderApp({ items: [{ ...meeting(), isReadOnly: true }] })

    await open('sitzung')

    expect(app.text('.panel .dayp')).toBe('Dieser Eintrag lässt sich nicht ändern.')
    expect(field('title').disabled).toBe(true)
    expect(field('start').disabled).toBe(true)
    expect(field<HTMLSelectElement>('reminder').disabled).toBe(true)
    expect(app.$('.panel [data-shift]')).toBeNull()
    expect(footer()).toEqual(['Schliessen'])
  })

  it('folgt dem Eintrag, wenn er bei offenem Feld gezogen wird', async () => {
    app = await renderApp({ items: [meeting()] })
    await open('sitzung')
    await type('title', 'Sitzung, neu')

    release(
      dragTo(
        element('.blk[data-item="sitzung"]'),
        centerOf(element('.tgc[data-date="2027-01-14"]')),
      ),
    )
    await app.settled()

    expect(field('start').textContent).toBe('Do. 14. Januar 2027')
    expect(field('title').value).toBe('Sitzung, neu')
  })
})

describe('Wiederholung im seitlichen Feld (V79)', () => {
  it('bietet die einfachen Regeln und ein Ende', async () => {
    app = await renderApp({ items: [meeting()] })
    await open('sitzung')
    expect(options('repeat')).toEqual([
      'Keine',
      'Täglich',
      'Wöchentlich',
      'Alle 2 Wochen',
      'Monatlich',
      'Jährlich',
    ])
    expect(has('until')).toBe(false)

    await choose('repeat', 'weekly')
    expect(field('until').textContent).toBe('ohne Ende')
    await act('save')

    expect(calls('modifyItem')[0]?.[1]).toEqual({ repeat: 'weekly', repeatUntilMs: null })
  })

  it('zeigt eine in Thunderbird angelegte Regel als «Eigene Regel» und lässt sie stehen', async () => {
    app = await renderApp({
      items: [{ ...meeting(), isSeries: true, recurrenceId: 'r1', repeat: 'custom' }],
    })
    await open('sitzung')

    expect(field<HTMLSelectElement>('repeat').value).toBe('custom')
    expect(options('repeat').at(-1)).toBe('Eigene Regel')
    await type('title', 'Sitzung, neu')
    await act('save')
    await app.click('.dlg [data-answer="all"]')

    expect(calls('modifyItem')[0]?.slice(1)).toEqual([{ title: 'Sitzung, neu' }, { scope: 'all' }])
  })

  it('ändert die Regel eines Vorkommens ohne Frage für die ganze Serie', async () => {
    app = await renderApp({
      items: [{ ...meeting(), isSeries: true, recurrenceId: 'r1', repeat: 'weekly' }],
    })
    await open('sitzung')

    await choose('repeat', 'daily')
    await act('save')

    expect(app.$('.dlg')).toBeNull()
    expect(calls('modifyItem')[0]?.slice(1)).toEqual([
      { repeat: 'daily', repeatUntilMs: null },
      { scope: 'all' },
    ])
  })
})

describe('Kalender und Art wechseln', () => {
  it('zieht in den gewählten Kalender um; «Rückgängig» holt den Eintrag zurück', async () => {
    app = await renderApp({ items: [meeting()], calendars: calendars() })
    await open('sitzung')

    await choose('calendar', 'home')
    await act('save')

    expect(calls('moveItem')).toEqual([
      [{ calendarId: 'work', id: 'sitzung', recurrenceId: null }, { calendarId: 'home' }, {}, {}],
    ])
    expect(toast()).toBe('Termin gespeichert in «Privat»: Di. 12. Januar, 09:00–10:00')

    await app.click('.toast [data-act="undo"]')
    expect(calls('restoreItem')).toEqual([
      [
        { calendarId: 'work', id: 'sitzung', recurrenceId: null },
        { calendarId: 'home', id: 'sitzung', recurrenceId: null },
      ],
    ])
    expect(app.source.items.map((entry) => entry.calendarId)).toEqual(['work'])
  })

  it('sagt bei einem Vorkommen, dass Kalender und Art für die ganze Serie gelten (V120)', async () => {
    app = await renderApp({
      items: [{ ...meeting(), isSeries: true, recurrenceId: 'r1', repeat: 'weekly' }],
      calendars: calendars(),
    })
    await open('sitzung')
    const note = () => app.text('.panel [data-note="series"]')
    expect(note()).toBe('')

    await choose('calendar', 'home')
    expect(note()).toBe('Gilt für alle Vorkommen der Serie.')

    await choose('calendar', 'work')
    expect(note()).toBe('')

    await app.click('.panel .ph [data-type="task"]')
    expect(note()).toBe('Gilt für alle Vorkommen der Serie.')
  })

  it('zeigt den Hinweis zur Serie bei einem einzelnen Termin nicht', async () => {
    app = await renderApp({ items: [meeting()], calendars: calendars() })
    await open('sitzung')

    await choose('calendar', 'home')

    expect(app.$('.panel [data-note="series"]')).toBeNull()
  })

  it('wandelt einen Termin über den Umschalter in eine Aufgabe um (E11)', async () => {
    app = await renderApp({ items: [meeting()] })
    await open('sitzung')

    await app.click('.panel .ph [data-type="task"]')
    expect(field<HTMLSelectElement>('estimate').value).toBe('60')
    await act('save')

    expect(calls('moveItem')[0]?.slice(1)).toEqual([{ type: 'task' }, {}, {}])
    expect(toast()).toBe('In Aufgabe umgewandelt: Sitzung · Di. 12. Januar, 09:00')
  })
})
