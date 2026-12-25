import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { CalendarItems, Item } from '../../src/core/calendar/types'
import { atMinutes, startOfDay } from '../../src/core/time/days'
import { addDays, startOfWeek } from '../../src/core/time/week'
import { ics, icsEvent } from '../support/ics'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let thunderbird: RunningThunderbird
let client: CalendarClient
let calendarId: string

const today = startOfDay(Date.now())
const monday = startOfWeek(today)
const tomorrow = addDays(today, 1)
const panel = (name: string) => `.panel [data-f="${name}"]`
/** Tastenwerte von WebDriver */
const CONTROL = '\uE009'
const TAB = '\uE004'
const ARROW_DOWN = '\uE015'
const ENTER = '\uE007'

const itemsOf = (results: CalendarItems[]) =>
  results.find((result) => result.calendarId === calendarId)?.items ?? []
async function stored(id: string): Promise<Item | undefined> {
  const read = await client.api<CalendarItems[]>(`getItems(${monday}, ${addDays(monday, 14)})`)
  return itemsOf(read).find((item) => item.id === id)
}
const tasks = async () => itemsOf(await client.api<CalendarItems[]>(`getTasks("all")`))
const toast = async () => (await client.texts('.toast .msg'))[0]
const closed = () =>
  client.waitFor('Feld geschlossen', async () => (await client.texts('.panel')).length === 0)

// Alles erfunden.
beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new CalendarClient(thunderbird)
  calendarId = await client.createCalendar('Arbeit', '#1f6feb')
  await client.addIcs(
    calendarId,
    ics(
      icsEvent({
        uid: 'sitzung',
        title: 'Sitzung',
        startMs: atMinutes(today, 9 * 60),
        endMs: atMinutes(today, 10 * 60),
      }),
      icsEvent({
        uid: 'kunde',
        title: 'Kundentermin',
        startMs: atMinutes(today, 13 * 60),
        endMs: atMinutes(today, 14 * 60),
      }),
    ),
  )
  await client.openCalendarTab()
  await client.waitForElements('.blk', 2)
})
afterAll(async () => {
  await thunderbird?.stop()
})

describe('Seitliches Feld im echten Thunderbird', () => {
  it('legt eine neue Aufgabe im Standardkalender an', async () => {
    await client.click('.tb [data-act="new-task"]')
    await client.waitForElements('.panel')
    expect(await client.texts(`${panel('calendar')} option`)).toContain('Arbeit (lokal)')
    await client.fill(panel('title'), 'Offerte schreiben')

    await client.click('.panel [data-act="save"]')

    const task = await client.waitFor('Aufgabe gespeichert', async () =>
      (await tasks()).find((entry) => entry.title === 'Offerte schreiben'),
    )
    expect(task).toMatchObject({
      type: 'task',
      startMs: atMinutes(tomorrow, 8 * 60),
      endMs: atMinutes(tomorrow, 8 * 60 + 30),
    })
    expect(await toast()).toMatch(/^Aufgabe gespeichert in «Arbeit»: .+, 08:00$/)
    await closed()
  })

  it('zeigt einen Termin, warnt bei Überschneidung und speichert die neue Zeit', async () => {
    await client.press('.blk[data-item="sitzung"]')
    await client.waitForElements('.panel')
    expect(await client.values(panel('title'))).toEqual(['Sitzung'])
    expect(await client.values(panel('startTime'))).toEqual(['09:00'])

    await client.fill(panel('startTime'), '13:30')
    await client.fill(panel('reminder'), '15')
    await client.fill(panel('location'), 'Zimmer 3')

    expect(await client.waitForElements('.panel .dayp.warn')).toEqual([
      'Überschneidet sich mit Kundentermin (13:00–14:00)',
    ])
    await client.screenshot('feld-termin.png')
    await client.click('.panel [data-act="save"]')

    await client.waitFor(
      'Termin gespeichert',
      async () => (await stored('sitzung'))?.startMs === atMinutes(today, 13 * 60 + 30),
    )
    expect(await stored('sitzung')).toMatchObject({
      endMs: atMinutes(today, 14 * 60 + 30),
      location: 'Zimmer 3',
      reminders: [{ minutesBefore: 15 }],
    })
    await closed()
  })

  it('löscht den Termin aus dem Feld; «Rückgängig» bringt ihn samt Ort zurück', async () => {
    await client.press('.blk[data-item="sitzung"]')
    await client.waitForElements('.panel')

    await client.click('.panel [data-act="delete"]')
    await client.waitFor('gelöscht', async () => !(await stored('sitzung')))
    expect(await toast()).toBe('Gelöscht: Sitzung')
    await client.click('.toast [data-act="undo"]')

    const back = await client.waitFor('zurück', () => stored('sitzung'))
    expect(back).toMatchObject({ title: 'Sitzung', location: 'Zimmer 3' })
  })

  it('wandelt den Termin über den Umschalter in eine Aufgabe um', async () => {
    await client.waitForElements('.blk[data-item="sitzung"]')
    await client.press('.blk[data-item="sitzung"]')
    await client.waitForElements('.panel')

    await client.click('.panel .ph [data-type="task"]')
    await client.click('.panel [data-act="save"]')

    const task = await client.waitFor('umgewandelt', async () =>
      (await tasks()).find((entry) => entry.title === 'Sitzung'),
    )
    expect(task).toMatchObject({
      type: 'task',
      startMs: atMinutes(today, 13 * 60 + 30),
      endMs: atMinutes(today, 14 * 60 + 30),
      location: 'Zimmer 3',
    })
    expect(await toast()).toMatch(/^In Aufgabe umgewandelt: Sitzung · .+, 13:30$/)
  })

  it('schreibt eine formatierte Beschreibung mit Tabelle; Thunderbird und Outlook können sie lesen', async () => {
    const description = panel('description')
    await client.press('.blk[data-item="kunde"]')
    await client.waitForElements('.panel .desc .dtb.main')

    await client.type(description, [...'Bitte '])
    await client.type(description, ['b'], CONTROL)
    await client.type(description, [...'heute'])
    expect(await client.html(description)).toBe('<p>Bitte <strong>heute</strong></p>')
    expect(await client.texts('.panel .desc .hint')).toEqual([
      'Formatierung ist in Thunderbird und Outlook sichtbar, andere Apps zeigen reinen Text.',
    ])

    await client.click('.panel .desc [data-cmd="table"]')
    await client.waitForElements('.panel .desc .dtb.tbl')
    await client.type(description, ['A', TAB, 'B'])
    expect(await client.texts(`${description} table tr:first-child > *`)).toEqual(['A', 'B', ''])
    await client.show('.panel .desc')
    await client.screenshot('feld-beschreibung.png')
    await client.click('.panel [data-act="save"]')

    const saved = await client.waitFor('Beschreibung gespeichert', async () => {
      const item = await stored('kunde')
      return item?.descriptionHtml.includes('<table') ? item : undefined
    })
    expect(saved.descriptionHtml).toContain('<strong>heute</strong>')
    expect(saved.descriptionText).toContain('Bitte heute')
    const ics = ((await client.storedIcs(calendarId, 'kunde')) ?? '').replace(/\r?\n[ \t]/g, '')
    expect(ics).toMatch(/^DESCRIPTION;ALTREP="data:text\/html,/m)
    expect(ics).toMatch(/^X-ALT-DESC;FMTTYPE=text\/html:<p>Bitte <strong>heute<\/strong><\/p>/m)
    await closed()

    await client.setDark(true)
    await client.press('.blk[data-item="kunde"]')
    await client.waitForElements('.panel .desc .dtb.main')
    expect(await client.texts(`${description} strong`)).toEqual(['heute'])
    expect(await client.texts(`${description} table tr:first-child > *`)).toEqual(['A', 'B', ''])
    await client.show('.panel .desc')
    await client.screenshot('feld-beschreibung-dunkel.png')
    await client.click('.panel [data-act="cancel"]')
    await client.setDark(false)
    await closed()
  })

  // Shift+F10 und die Menütaste lassen sich hier nicht nachstellen: Linux macht das Ereignis aus
  // der echten Taste. Der Rechtsklick läuft denselben Weg durch Thunderbird.
  it('öffnet per Rechtsklick das Menü des Eintrags statt Thunderbirds eigenem und verschiebt ihn', async () => {
    const block = '.blk[data-item="kunde"]'
    await client.waitForElements(block)

    await client.rightClick(block)

    expect(await client.waitForElements('.ctx [role="menuitem"]', 7)).toEqual([
      'In Aufgabe umwandeln',
      'Nächster Tag, 08:00',
      'In 3 Tagen, 08:00',
      'Nächste Woche, 08:00',
      'Bearbeiten …',
      'Duplizieren …',
      'Löschen',
    ])
    expect(await client.texts('.ctx .lb')).toEqual(['Termin «Kundentermin»', 'Verschieben auf'])
    expect(await client.openNativeMenus()).toEqual([])
    await client.screenshot('menue-eintrag.png')

    await client.type('.ctx [role="menuitem"]', [ARROW_DOWN, ENTER])

    await client.waitFor(
      'verschoben',
      async () => (await stored('kunde'))?.startMs === atMinutes(tomorrow, 8 * 60),
    )
    expect(await client.texts('.ctx')).toEqual([])
    expect(await toast()).toMatch(/^Verschoben auf .+, 08:00–09:00$/)
  })

  it('dupliziert über das Menü: erst im Feld, geschrieben beim Speichern; «Löschen» nimmt es wieder weg (K9.4, K9.5)', async () => {
    const block = '.blk[data-item="kunde"]'
    const choose = (label: string) =>
      client.page(
        `const line = [...content.document.querySelectorAll('.ctx [role="menuitem"]')]
          .find((entry) => entry.textContent === ${JSON.stringify(label)});
        if (!line) throw new Error('Kein Befehl: ' + ${JSON.stringify(label)});
        line.click();`,
      )
    const copies = async () =>
      itemsOf(
        await client.api<CalendarItems[]>(`getItems(${monday}, ${addDays(monday, 14)})`),
      ).filter((item) => item.title === 'Kundentermin')
    await client.waitForElements(block)

    await client.rightClick(block)
    await client.waitForElements('.ctx [role="menuitem"]', 7)
    await choose('Duplizieren …')

    await client.waitForElements('.panel')
    expect(await client.values(panel('title'))).toEqual(['Kundentermin'])
    expect(await client.values(panel('startTime'))).toEqual(['08:00'])
    expect(await client.texts('.panel .pf button')).toEqual(['Speichern', 'Abbrechen'])
    expect(await copies()).toHaveLength(1)
    await client.screenshot('duplikat-im-feld.png')

    await client.click('.panel [data-act="save"]')
    await client.waitFor('Duplikat gespeichert', async () => (await copies()).length === 2)
    const [first, second] = await copies()
    expect(second).toMatchObject({ startMs: first?.startMs, endMs: first?.endMs })
    expect(second?.id).not.toBe(first?.id)

    // Das seitliche Feld des Originals führt den Knopf «Duplizieren» rechts von «Abbrechen»
    await client.press(block)
    await client.waitForElements('.panel')
    expect(await client.texts('.panel .pf button')).toEqual([
      'Speichern',
      'Abbrechen',
      'Duplizieren',
      '',
    ])
    expect(
      await client.page<string>(
        `return content.document.querySelector('.panel .pf [data-act="delete"]').getAttribute('aria-label')`,
      ),
    ).toBe('Löschen')
    await client.screenshot('feld-duplizieren-knopf.png')
    await client.click('.panel [data-act="cancel"]')
    await closed()

    await client.rightClick(block)
    await client.waitForElements('.ctx [role="menuitem"]', 7)
    await choose('Löschen')
    await client.waitFor('gelöscht', async () => (await copies()).length === 1)
    expect(await toast()).toBe('Gelöscht: Kundentermin')
  })

  it('zeigt das Feld für einen neuen Termin auch im dunkeln Farbschema', async () => {
    await client.setDark(true)
    await client.click('.tb [data-act="new-event"]')
    await client.waitForElements('.panel')
    await client.fill(panel('title'), 'Offsite')
    expect(await client.texts(panel('repeat'))).toEqual(['Keine'])

    // Die Wiederholung stellt ein Dialog ein; im Feld steht die Regel in Worten (K8.5)
    const dialog = '.dlg.rpt'
    await client.click(panel('repeat'))
    await client.waitForElements(dialog)
    await client.click(`${dialog} [data-frequency="weekly"]`)
    await client.fill(`${dialog} [data-f="interval"]`, '2')
    await client.click(`${dialog} [name="end"][value="count"]`)
    expect(await client.texts(`${dialog} [data-note="repeat-summary"]`)).toEqual([
      'Alle 2 Wochen, 10 Mal',
    ])
    await client.screenshot('wiederholung-dunkel.png')
    await client.setDark(false)
    await client.screenshot('wiederholung.png')
    await client.setDark(true)
    await client.click(`${dialog} [data-act="repeat-apply"]`)

    expect(await client.texts(dialog)).toEqual([])
    expect(await client.texts(panel('repeat'))).toEqual(['Alle 2 Wochen, 10 Mal'])
    await client.screenshot('feld-dunkel.png')
    await client.click('.panel [data-act="cancel"]')
    await client.setDark(false)
    await closed()
  })
})
