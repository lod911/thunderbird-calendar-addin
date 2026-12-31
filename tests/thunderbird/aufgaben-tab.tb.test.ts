// Der Tab «Linus-Aufgaben» im echten Thunderbird: öffnet über seinen Knopf, zeigt die Aufgaben
// aus Thunderbirds Kalendern, hakt ab, filtert und merkt sich die Ansicht.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Item } from '../../src/core/calendar/types'
import { formatDateNumeric, formatDayNumeric } from '../../src/core/format/format'
import { isoDate, startOfDay } from '../../src/core/time/days'
import { addDays } from '../../src/core/time/week'
import { ics, icsDay, icsTask } from '../support/ics'
import { CalendarClient, sleep } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let thunderbird: RunningThunderbird
let client: CalendarClient

const today = startOfDay(Date.now())
const day = (offset: number) => addDays(today, offset)
const allDay = (offset: number) => ({ startMs: day(offset), endMs: day(offset), isAllDay: true })

const titles = () => client.texts('.ttable tr.trow td[data-col="title"]')
const cell = async (id: string, column: string) =>
  (await client.texts(`.ttable tr.trow[data-id="${id}"] td[data-col="${column}"]`))[0] ?? null
const count = async (view: string) =>
  (await client.texts(`.tside .tview[data-view="${view}"] .n`))[0] ?? null
const rows = async () =>
  (await client.api<{ items: Item[] }[]>('getTaskRows()')).flatMap((read) => read.items)
const toast = () => client.texts('.toast .msg')

beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new CalendarClient(thunderbird)
  const workId = await client.createCalendar('Arbeit', '#1f6feb')
  const homeId = await client.createCalendar('Privat', '#bf3989')
  await client.addIcs(
    workId,
    ics(
      icsTask({ uid: 'belege', title: 'Belege sortieren', ...allDay(-1) }),
      icsTask({ uid: 'offerte', title: 'Offerte Beispiel AG senden', ...allDay(1) }),
      icsTask({ uid: 'bericht', title: 'Bericht lesen' }),
      icsTask({
        uid: 'serie',
        title: 'Wochenbericht',
        ...allDay(2),
        extra: ['RRULE:FREQ=WEEKLY'],
      }),
      icsTask({
        uid: 'rueckruf',
        title: 'Rückruf Muster',
        ...allDay(-2),
        extra: ['STATUS:COMPLETED', `COMPLETED:${icsDay(day(-1))}T090000Z`, 'PERCENT-COMPLETE:100'],
      }),
    ),
  )
  await client.addIcs(
    homeId,
    ics(
      icsTask({
        uid: 'muster',
        title: 'Muster bestellen',
        ...allDay(3),
        extra: ['PERCENT-COMPLETE:40'],
      }),
    ),
  )
  await client.openTasksTab()
  await client.waitForElements('.ttable tr.trow', 5)
})
afterAll(async () => {
  await thunderbird?.stop()
})

describe('Tab «Linus-Aufgaben» im echten Thunderbird', () => {
  it('öffnet über seinen Knopf als eigener Tab mit eigenem Titel und Symbol', async () => {
    const label = await client.tasksTabLabel()

    expect(label.title).toBe('Linus-Aufgaben')
    expect(label.icon).toContain('<title>Linus-Aufgaben</title>')
    expect(await client.isAddressBarShown()).toBe(false)
    expect(await client.calendarTabCount()).toBe(0)
    expect(await client.texts('.tb .ttl')).toEqual(['Linus-Aufgaben'])
  })

  it('zeigt die offenen Aufgaben aus Thunderbirds Kalendern, nach Fälligkeit geordnet', async () => {
    expect(await titles()).toEqual([
      'Belege sortieren',
      'Offerte Beispiel AG senden',
      'Wochenbericht',
      'Muster bestellen',
      'Bericht lesen',
    ])
    expect((await client.texts('.ttable tr.tgrp .k'))[0]).toBe('Fällig: Überfällig')
    expect(await cell('muster', 'calendar')).toBe('Privat')
    expect(await cell('muster', 'percent')).toBe('40 %')
    expect(await cell('muster', 'status')).toBe('Angefangen')
    expect(await cell('muster', 'due')).toBe(formatDateNumeric(day(3)))
    expect(await count('all')).toBe('6')
    expect(await count('late')).toBe('1')
    expect(await count('done')).toBe('1')
    expect(await client.texts('.tside .tchk[data-calendar] .nm')).toEqual(['Arbeit', 'Privat'])
    await client.screenshot('aufgaben-hell.png')
  })

  it('zeigt eine Serie als eine Zeile: ihr erstes offenes Vorkommen', async () => {
    const serie = (await rows()).filter((task) => task.id === 'serie')

    expect(serie).toHaveLength(1)
    expect(serie[0]).toMatchObject({ isSeries: true, isCompleted: false, endMs: day(2) })
    expect(serie[0]?.recurrenceId).not.toBeNull()
    expect(await cell('serie', 'due')).toBe(formatDateNumeric(day(2)))
    expect(await cell('serie', 'repeat')).toBe('Wöchentlich')
  })

  it('zeigt die erledigten Aufgaben in ihrer Ansicht', async () => {
    await client.click('.tside .tview[data-view="done"]')
    await client.waitFor('Ansicht «Erledigt»', async () => (await titles()).length === 1)

    expect(await titles()).toEqual(['Rückruf Muster'])

    await client.click('.tside .tview[data-view="open"]')
    await client.waitForElements('.ttable tr.trow', 5)
  })

  it('hakt eine Aufgabe ab: Sie ist in Thunderbird erledigt und verlässt «Offen»', async () => {
    await client.click('.ttable tr.trow[data-id="belege"] .tbox')
    await client.waitFor('abgehakt', async () => !(await titles()).includes('Belege sortieren'))

    expect((await rows()).find((task) => task.id === 'belege')).toMatchObject({
      isCompleted: true,
      percentComplete: 100,
    })
    expect(await toast()).toEqual(['Erledigt: Belege sortieren'])
    expect(await count('done')).toBe('2')
  })

  it('rückt eine Serie nach dem Abhaken auf die nächste Fälligkeit; «Rückgängig» holt sie zurück', async () => {
    await client.click('.ttable tr.trow[data-id="serie"] .tbox')
    await client.waitFor(
      'Serie weitergerückt',
      async () => (await cell('serie', 'due')) === formatDateNumeric(day(9)),
    )

    // Darunter kann noch die Meldung zur Aufgabe von vorhin stehen; zur Serie gibt es nur die eine
    const aboutSeries = async () => (await toast()).filter((text) => text.includes('Wochenbericht'))
    await client.waitFor('eine Meldung zur Serie', async () => (await aboutSeries()).length === 1)
    expect((await toast())[0]).toBe(
      `«Wochenbericht» erledigt · nächste Fälligkeit ${formatDateNumeric(day(9))}`,
    )
    expect((await rows()).find((task) => task.id === 'serie')).toMatchObject({
      isCompleted: false,
      endMs: day(9),
    })

    await client.click('.toast [data-act="undo"]')
    await client.waitFor(
      'Serie wieder am alten Vorkommen',
      async () => (await cell('serie', 'due')) === formatDateNumeric(day(2)),
    )
  })

  it('sucht unscharf und filtert je Spalte', async () => {
    await client.fill('.tsearch', 'mustr')
    await client.waitFor('gesucht', async () => (await titles()).length === 1)

    expect(await titles()).toEqual(['Muster bestellen'])
    expect(await client.texts('.ttable td[data-col="title"] mark')).toEqual(['Must', 'r'])

    await client.fill('.tsearch', '')
    await client.fill('.tfl input[data-filter="calendar"]', 'arb')
    await client.waitFor('gefiltert', async () => (await titles()).length === 3)

    expect(await titles()).toEqual(['Offerte Beispiel AG senden', 'Wochenbericht', 'Bericht lesen'])

    await client.click('.tbar.flt [data-act="clear-filters"]')
    await client.waitForElements('.ttable tr.trow', 4)
  })

  it('wählt «Fällig im Zeitraum» im Overlay mit zwei Klicks', async () => {
    await client.click('.trng .day[data-range="from"]')
    await client.waitForElements('.pick.trp .hmo', 3)
    await client.click(`.trp .hc[data-date="${isoDate(day(2))}"]`)
    await client.waitForElements('.trp .hc.single')

    expect(await client.texts('.trp .pkf .say')).toEqual([
      `Letzten Tag wählen (Esc: nur ab ${formatDayNumeric(day(2))})`,
    ])
    await client.screenshot('aufgaben-zeitraum-hell.png')

    await client.click(`.trp .hc[data-date="${isoDate(day(3))}"]`)
    await client.waitFor('Overlay zu', async () => (await client.texts('.pick.trp')).length === 0)

    expect(await titles()).toEqual(['Wochenbericht', 'Muster bestellen'])
    expect(await client.texts('.trng .day')).toEqual([
      formatDayNumeric(day(2)),
      formatDayNumeric(day(3)),
    ])
  })

  it('sieht auch dunkel richtig aus', async () => {
    await client.setDark(true)
    await client.screenshot('aufgaben-dunkel.png')
    await client.click('.trng .day[data-range="to"]')
    await client.waitForElements('.pick.trp .hc.start')
    await client.screenshot('aufgaben-zeitraum-dunkel.png')

    expect(await client.texts('.trp .hc.in')).toEqual([])
    expect(await client.texts('.trp .hc.end b')).toEqual([String(new Date(day(3)).getDate())])

    await client.click('.trp [data-pick="close"]')
    await client.setDark(false)
  })

  it('merkt sich die Ansicht über das Schliessen des Tabs hinaus', async () => {
    // Gemerkt wird kurz nach der letzten Änderung
    await sleep(600)
    await client.closeTasksTab()
    await client.openTasksTab()
    await client.waitForElements('.ttable tr.trow', 2)

    expect(await client.texts('.trng .day')).toEqual([
      formatDayNumeric(day(2)),
      formatDayNumeric(day(3)),
    ])
    expect(await titles()).toEqual(['Wochenbericht', 'Muster bestellen'])

    await client.click('.trng [data-clear="from"]')
    await client.click('.trng [data-clear="to"]')
    await client.waitForElements('.ttable tr.trow', 4)
  })

  it('öffnet die Aufgabe im seitlichen Feld und zeigt sie auf Wunsch im Kalender', async () => {
    await client.click('.ttable tr.trow[data-id="muster"] td[data-col="title"]')
    await client.waitForElements('.panel input.ttl')

    expect(await client.values('.panel input.ttl')).toEqual(['Muster bestellen'])

    // Seit K12.8 im Menü der Zeile statt in der Fusszeile
    await client.rightClick('.ttable tr.trow[data-id="muster"] td[data-col="title"]')
    await client.waitForElements('.ctx[role="menu"] [data-cmd="showInCalendar"]')
    await client.click('.ctx[role="menu"] [data-cmd="showInCalendar"]')
    await client.waitFor('Kalender-Tab vorn', () => client.isCalendarTabShown())

    expect(await client.calendarTabCount()).toBe(1)
  })
})
