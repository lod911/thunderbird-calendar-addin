// K5.3: der Bereich Zeit finden im echten Thunderbird. Alles in der nächsten Woche, damit kein
// Tag vergangen ist. Alles erfunden.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { findTitle, slotLabel } from '../../src/core/find-time/slots'
import { atMinutes, isoDate } from '../../src/core/time/days'
import { addDays, startOfWeek } from '../../src/core/time/week'
import { ics, icsEvent } from '../support/ics'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let thunderbird: RunningThunderbird
let client: CalendarClient

const HOUR_PX = 44
const thisWeek = startOfWeek(Date.now())
const monday = addDays(thisWeek, 7)
const tuesday = addDays(monday, 1)
const wednesday = addDays(monday, 2)
const thursday = addDays(monday, 3)
const friday = addDays(monday, 4)
const column = (dayMs: number) => `.zg .fc[data-date="${isoDate(dayMs)}"]`
/** Punkt in der Spalte eines Tages; der Tag beginnt um 08:00 */
const at = (hour: number, minute = 0) => ({ x: 30, y: ((hour * 60 + minute - 480) / 60) * HOUR_PX })
const slot = (dayMs: number, from: number, to: number) =>
  slotLabel({ startMs: atMinutes(dayMs, from), endMs: atMinutes(dayMs, to) })
const proposals = () => client.texts('.zs ol li .what')

beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new CalendarClient(thunderbird)
  const calendarId = await client.createCalendar('Arbeit', '#1f6feb')
  await client.addIcs(
    calendarId,
    ics(
      icsEvent({
        uid: 'sitzung',
        title: 'Sitzung',
        startMs: atMinutes(tuesday, 9 * 60),
        endMs: atMinutes(tuesday, 10 * 60 + 30),
      }),
      icsEvent({
        uid: 'frei',
        title: 'Mittag',
        startMs: atMinutes(tuesday, 12 * 60),
        endMs: atMinutes(tuesday, 13 * 60),
        extra: ['TRANSP:TRANSPARENT'],
      }),
      icsEvent({
        uid: 'messe',
        title: 'Messe',
        startMs: wednesday,
        endMs: thursday,
        isAllDay: true,
      }),
    ),
  )
  await client.openCalendarTab()
  await client.waitForElements('.tb')
})
afterAll(async () => {
  await thunderbird?.stop()
})

describe('Bereich Zeit finden im echten Thunderbird', () => {
  it('zeigt die Woche und blättert zur nächsten', async () => {
    await client.click('.tb .seg [data-area="findTime"]')
    await client.waitForElements('.zg .fc', 7)
    expect(await client.texts('.tb .ttl')).toEqual([findTitle(thisWeek)])

    await client.click('.tb [aria-label="Nächste Woche"]')

    await client.waitForElements(`${column(tuesday)} .busy`)
    expect(await client.texts('.tb .ttl')).toEqual([findTitle(monday)])
  })

  it('zeigt freie Zeit grün und besetzte grau; «frei» Markiertes und Ganztägiges belegen nichts', async () => {
    expect(await client.texts(`${column(tuesday)} .gap`)).toEqual([
      'frei 08:00–09:00',
      'frei 10:30–17:00',
    ])
    expect(await client.texts(`${column(tuesday)} .busy`)).toEqual(['Sitzung'])
    expect(await client.texts(`${column(wednesday)} .gap`)).toEqual(['frei 08:00–17:00'])
    expect(await client.texts(`.zg .dh[data-date="${isoDate(wednesday)}"] .ad`)).toEqual([
      'ganztägig: Messe',
    ])
  })

  it('setzt mit einem Klick die gewählte Dauer und mit Ziehen eine eigene Zeitspanne', async () => {
    await client.pressAt(column(thursday), at(10, 40))
    await client.waitForElements('.zs ol li')
    expect(await proposals()).toEqual([slot(thursday, 630, 690)])

    await client.pressAt(column(thursday), at(13, 5), at(14, 40))
    await client.waitForElements('.zs ol li', 2)
    expect(await proposals()).toEqual([slot(thursday, 630, 690), slot(thursday, 780, 885)])
  })

  it('lässt besetzte Zeit wählen und zeigt die Überschneidung rot', async () => {
    await client.pressAt(column(tuesday), at(9, 10))

    await client.waitForElements('.zg .slot.bad')
    expect(await client.texts('.zs ol li .bad')).toEqual(['überschneidet sich mit Sitzung'])
    await client.screenshot('zeit-finden.png')
    await client.setDark(true)
    await client.screenshot('zeit-finden-dunkel.png')
    await client.setDark(false)
  })

  it('schlägt den ganzen Tag vor und entfernt einen Vorschlag mit dem Kreuz', async () => {
    await client.click(`.zg .dh[data-date="${isoDate(friday)}"]`)
    await client.waitForElements('.zs ol li', 4)
    expect((await proposals()).at(-1)).toBe(slot(friday, 480, 1020))

    await client.click('.zs ol li:last-child [aria-label="Entfernen"]')
    await client.waitForElements('.zs ol li', 3)
    expect((await proposals()).at(-1)).toBe(slot(thursday, 780, 885))
  })

  it('setzt ohne Maus einen Vorschlag an den Anfang einer freien Lücke', async () => {
    await client.click(`${column(wednesday)} button.gap`)

    await client.waitForElements('.zs ol li', 4)
    expect(await proposals()).toContain(slot(wednesday, 480, 540))
  })

  it('öffnet aus dem seitlichen Feld die Woche des Termins mit seiner Dauer', async () => {
    await client.click('.tb .seg [data-area="plan"]')
    await client.waitForElements('.tb [aria-label="Weiter"]')
    await client.click('.tb [aria-label="Weiter"]')
    await client.waitForElements('.blk[data-item="sitzung"]')
    await client.press('.blk[data-item="sitzung"]')
    await client.waitForElements('.panel [data-act="find-time"]')

    await client.click('.panel [data-act="find-time"]')

    await client.waitForElements('.zg .fc', 7)
    expect(await client.texts('.tb .ttl')).toEqual([findTitle(monday)])
    expect(await client.values('.tb select[data-act="duration"]')).toEqual(['90'])
    expect(await client.texts('.panel')).toEqual([])
    expect(await proposals()).toHaveLength(4)
  })
})
