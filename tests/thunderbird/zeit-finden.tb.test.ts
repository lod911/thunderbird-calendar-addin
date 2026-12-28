// K5.3: der Bereich Zeit finden im echten Thunderbird. Alles in der nächsten Woche, damit kein
// Tag vergangen ist. Alles erfunden.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { findTitle, slotLabel } from '../../src/core/find-time/slots'
import { tableDate } from '../../src/core/find-time/table'
import { monthWeeks } from '../../src/core/layout/bars'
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
const INVITATION = {
  messageId: 'workshop@example.com',
  date: new Date(Date.now() - 3_600_000),
  from: 'Rita Beispiel <rita@example.com>',
  subject: 'Workshop',
  body: 'Hallo Ben\n\nPasst dir der Donnerstag für den Workshop?\n\nGruss, Rita',
}

beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new CalendarClient(thunderbird)
  const calendarId = await client.createCalendar('Arbeit', '#1f6feb')
  await client.addMail(INVITATION)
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
  await client.openCalendarWeek()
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

  it('scrollt mit Strg und Mausrad die Woche tageweise, ohne zu zoomen (K13.7)', async () => {
    const before = await client.zoom()

    await client.ctrlWheel('.zg .tgs', 120)

    await client.waitFor(
      'einen Tag weiter',
      async () => (await client.texts('.tb .ttl'))[0] === findTitle(tuesday),
    )
    expect(await client.zoom()).toBe(before)

    await client.ctrlWheel('.zg .tgs', -120)
    await client.waitFor(
      'wieder am Montag',
      async () => (await client.texts('.tb .ttl'))[0] === findTitle(monday),
    )
    expect(await client.zoom()).toBe(before)

    // Neben dem Raster bleibt Thunderbirds eigener Zoom: Das Add-in schluckt ihn dort nicht
    await client.ctrlWheel('.zs', -120)
    await client.waitFor('Zoom', async () => (await client.zoom()) !== before)
    await client.ctrlWheel('.zs', 120)
    await client.waitFor('Zoom zurück', async () => (await client.zoom()) === before)
    expect(await client.texts('.tb .ttl')).toEqual([findTitle(monday)])
  })

  it('wandert mit Shift und Mausrad tageweise wie in «Planen» (K14.1)', async () => {
    await client.wheel('.zg .tgs', 120, 'shift')
    await client.waitFor(
      'einen Tag weiter',
      async () => (await client.texts('.tb .ttl'))[0] === findTitle(tuesday),
    )

    await client.wheel('.zg .tgs', -120, 'shift')
    await client.waitFor(
      'wieder am Montag',
      async () => (await client.texts('.tb .ttl'))[0] === findTitle(monday),
    )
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
    // Freie Zeit steht weiter da, auch unter einem Vorschlag und nach dem Wechsel des Bereichs
    // (dass sie auch gemalt wird, zeigt die Aufnahme zeit-finden-tabelle.png)
    expect(await client.texts(`${column(wednesday)} .gap`)).toEqual(['frei 08:00–17:00'])
    expect(await client.texts(`${column(thursday)} .gap`)).toEqual(['frei 08:00–17:00'])
  })
})

describe('Tabelle für die Mail im echten Thunderbird (K5.4)', () => {
  const INTRO = 'Folgende Zeiten wären bei mir möglich:'
  const composed = (label: string) =>
    client.waitFor(label, async () => {
      const [body] = await client.composeBodies()
      return body?.includes(INTRO) ? body : null
    })
  const closeCompose = async () => {
    await client.closeComposeWindows()
    await client.waitFor('Fenster zu', async () => (await client.composeWindows()).length === 0)
  }

  it('zeigt die Vorschau mit Satz und Tabelle', async () => {
    expect(await client.texts('.zs [data-act="insert"]')).toEqual([
      'Als Tabelle in eine neue Mail einfügen',
    ])
    expect(await client.texts('.zs .draft p')).toEqual([INTRO])
    const cells = await client.texts('.zs .draft td')
    expect(cells).toHaveLength(8)
    expect(cells.slice(0, 2)).toEqual([tableDate(tuesday, 'shortMonth'), '09:00–10:00 Uhr'])
    await client.screenshot('zeit-finden-tabelle.png')
  })

  it('kopiert mit einem echten Klick die Tabelle, formatiert und als Text (K13.5)', async () => {
    const copy = '.zs [data-act="copy"]'
    await client.show(copy)

    await client.mouseDrag(copy, copy, { x: 8, y: 6 })

    const copied = await client.waitFor('kopiert', async () => {
      const content = await client.clipboard()
      return content.text ? content : null
    })
    const first = `${tableDate(tuesday, 'shortMonth')}, 09:00–10:00 Uhr`
    expect(copied.text.split('\n')).toHaveLength(4)
    expect(copied.text.startsWith(first)).toBe(true)
    expect(copied.html).toContain('<table')
    expect(copied.html).not.toContain(INTRO)
    expect(await client.texts('.zs [data-note="mail-problem"]')).toEqual([])
  })

  it('ohne Mailkonto mit Absenderadresse steht da, warum nichts aufgeht (V142)', async () => {
    await client.click('.zs [data-act="insert"]')

    await client.waitForElements('.zs [data-note="mail-problem"]')
    expect(await client.texts('.zs [data-note="mail-problem"]')).toEqual([
      'Für eine neue Mail braucht es ein Mailkonto mit Absenderadresse.',
    ])
    expect(await client.composeWindows()).toEqual([])
  })

  it('öffnet eine neue Mail ohne Empfänger und Betreff mit der Tabelle', async () => {
    await client.addMailAccount()

    await client.click('.zs [data-act="insert"]')

    const body = await composed('neue Mail offen')
    expect(await client.composeWindows()).toEqual([{ subject: '', to: '' }])
    expect(body).toContain('<table')
    expect(body).toContain(`${tableDate(tuesday, 'shortMonth')}</td>`)
    expect(body).toContain('09:00–10:00 Uhr</td>')
    expect(body).not.toContain('Guten Tag')
    await closeCompose()
    expect(await proposals()).toHaveLength(4)
    expect(await client.texts('.zs [data-note="mail-problem"]')).toEqual([])
  })

  it('setzt die Tabelle in die Antwort auf die Einladung, über das Zitat (V154, V155)', async () => {
    await client.storeRequest('findRequest', {
      startMs: atMinutes(thursday, 14 * 60),
      durationMinutes: 45,
      reply: { messageId: INVITATION.messageId, sender: 'Rita Beispiel', subject: 'Workshop' },
      at: Date.now(),
    })
    await client.waitForElements('.zs .bez')
    expect(await client.texts('.zs .bez .what')).toEqual([
      'Antwort an Rita Beispiel · Re: Workshop',
    ])
    expect(await client.values('.tb select[data-act="duration"]')).toEqual(['45'])
    expect(await client.texts('.zs [data-act="insert"]')).toEqual([
      'Als Tabelle in die Antwort einfügen',
    ])

    await client.click('.zs [data-act="insert"]')

    const body = await composed('Antwort offen')
    const [reply] = await client.composeWindows()
    expect(reply?.subject).toBe('Re: Workshop')
    expect(reply?.to).toContain('rita@example.com')
    expect(body.indexOf('<table')).toBeGreaterThan(-1)
    expect(body.indexOf('Passt dir der Donnerstag')).toBeGreaterThan(body.indexOf('</table>'))
    await closeCompose()
  })

  it('schlägt in der Monatsansicht ganze Tage vor, nur mit Datum (K13.6)', async () => {
    const nextMonth = new Date(monday)
    const day = new Date(nextMonth.getFullYear(), nextMonth.getMonth() + 1, 15).getTime()
    await client.click('.tb [data-act="find-view"] [data-view="month"]')
    await client.waitForElements('.zg .mows')
    await client.click('.tb [aria-label="Nächster Monat"]')
    const cell = `.zg .mc[data-date="${isoDate(day)}"]`
    await client.waitForElements(cell)

    await client.mouseDrag(cell, cell, { x: 40, y: 40 })

    await client.waitForElements(`${cell}.picked`)
    expect((await proposals()).at(-1)).toBe(slotLabel({ startMs: day, endMs: day, shape: 'date' }))
    await client.screenshot('zeit-finden-monat.png')

    // K14.1: Das Mausrad allein läuft wochenweise weiter, der gewählte Tag bleibt gewählt
    const firstWeek = monthWeeks(day)[0] ?? day
    const firstCell = (dayMs: number) =>
      `.zg .mow:first-child .mc:first-child[data-date="${isoDate(dayMs)}"]`
    await client.waitForElements(firstCell(firstWeek))
    await client.wheel('.zg .mows', 120)
    await client.waitForElements(firstCell(addDays(firstWeek, 7)))
    await client.wheel('.zg .mows', -120)
    await client.waitForElements(firstCell(firstWeek))
    await client.waitForElements(`${cell}.picked`)

    await client.click('.tb [data-act="find-view"] [data-view="week"]')
    await client.waitForElements('.zg .fc', 7)
  })

  it('löst den Bezug mit dem Kreuz', async () => {
    await client.click('.zs .bez [aria-label="Bezug zur Einladung lösen"]')

    await client.waitFor('Bezug gelöst', async () => (await client.texts('.zs .bez')).length === 0)
    expect(await client.texts('.zs [data-act="insert"]')).toEqual([
      'Als Tabelle in eine neue Mail einfügen',
    ])
  })
})
