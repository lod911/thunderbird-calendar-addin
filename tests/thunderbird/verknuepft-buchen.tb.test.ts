// Der ganze Weg im echten Thunderbird (K15.6 bis K15.8): Zeiten vorschlagen, provisorisch buchen,
// für alle speichern, definitiv buchen. Alles in der nächsten Woche und erfunden.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { CalendarItems } from '../../src/core/calendar/types'
import { isoDate } from '../../src/core/time/days'
import { addDays, startOfWeek } from '../../src/core/time/week'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let thunderbird: RunningThunderbird
let client: CalendarClient

const monday = addDays(startOfWeek(Date.now()), 7)
const days = [1, 3, 4].map((offset) => addDays(monday, offset))
const stored = async () =>
  (await client.api<CalendarItems[]>(`getItems(${monday}, ${addDays(monday, 7)})`))
    .flatMap(({ items }) => items)
    .toSorted((a, b) => (a.startMs ?? 0) - (b.startMs ?? 0))
const act = (name: string) => client.click(`.panel [data-act="${name}"]`)
/** Bild hell und dunkel */
async function shots(name: string): Promise<void> {
  await client.screenshot(`${name}.png`)
  await client.setDark(true)
  await client.screenshot(`${name}-dunkel.png`)
  await client.setDark(false)
}

beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new CalendarClient(thunderbird)
  await client.createCalendar('Arbeit', '#1f6feb')
  await client.openCalendarTab()
  await client.waitForElements('.tb')
  await client.click('.tb .seg [data-area="findTime"]')
  await client.waitForElements('.zg .fc', 7)
  await client.click('.tb [aria-label="Nächste Woche"]')
  await client.waitForElements(`.zg .dh[data-date="${isoDate(monday)}"]`)
})
afterAll(async () => {
  await thunderbird?.stop()
})

describe('Verknüpfte Termine buchen im echten Thunderbird', () => {
  it('bucht die Vorschläge provisorisch; die Liste bleibt ohne Rot', async () => {
    for (const day of days) await client.click(`.zg .dh[data-date="${isoDate(day)}"]`)
    await client.waitForElements('.zs ol li', 3)
    await client.click('.zs [data-act="book"]')
    await client.waitForElements('.panel .lktimes li', 3)
    await shots('buchen')
    await client.fill('.panel [data-f="title"]', 'Projektstart')
    await act('save')

    expect(await client.waitForElements('.zs ol li .ok', 3)).toEqual([
      'gebucht',
      'gebucht',
      'gebucht',
    ])
    expect(await client.texts('.zs ol li .bad')).toEqual([])
    const items = await stored()
    expect(items).toMatchObject(days.map(() => ({ title: 'Projektstart', isProvisional: true })))
    expect(new Set(items.map(({ linkId }) => linkId)).size).toBe(1)
    await shots('gebucht')
  })

  it('zeigt die Gruppe in der Lasche', async () => {
    await client.click('.zs .booked button')
    await client.waitForElements('.panel .lklist li', 3)
    await shots('verknuepft')
  })

  it('überträgt eine Angabe auf alle', async () => {
    await client.click('.panel [data-tab="data"]')
    await client.fill('.panel [data-f="title"]', 'Projektstart Halle 4')
    await act('save')
    await client.waitForElements('.dlg [data-answer="linked"]')
    await client.screenshot('verknuepft-frage.png')
    await client.click('.dlg [data-answer="linked"]')

    await client.waitFor('alle umbenannt', async () =>
      (await stored()).every(({ title }) => title === 'Projektstart Halle 4'),
    )
    expect(await stored()).toHaveLength(3)
  })

  it('bucht alle definitiv', async () => {
    await client.click('.tb .seg [data-area="findTime"]')
    await client.waitForElements('.zs .booked button')
    await client.click('.zs .booked button')
    await client.waitForElements('.panel .lklist li', 3)
    await act('confirm-all')

    await client.waitFor('alle definitiv', async () =>
      (await stored()).every(({ isProvisional }) => !isProvisional),
    )
    expect(new Set((await stored()).map(({ linkId }) => linkId)).size).toBe(1)
  })
})

describe('Ausserhalb der Lasche (K16.1 bis K16.3)', () => {
  const others = (count: number) => client.waitForElements('.toast .tl li', count)
  const starts = async () => (await stored()).map(({ startMs }) => isoDate(startMs ?? 0))
  /** Der Block des ersten Termins, wo immer er gerade steht */
  async function command(id: string): Promise<void> {
    const [first] = await stored()
    const block = `.blk[data-item="${first?.id}"]`
    await client.waitForElements(block)
    await client.rightClick(block)
    await client.waitForElements(`.ctx [data-cmd="${id}"]`)
    await client.click(`.ctx [data-cmd="${id}"]`)
  }

  it('verschiebt nur den einen und nennt die anderen; «Zeit finden» gibt die Zeit frei', async () => {
    await client.waitForElements('.panel [data-act="close"]')
    await client.click('.panel [data-act="close"]')
    await command('shift')

    expect(await others(2)).toHaveLength(2)
    // Die neueste steht zuoberst; darunter stehen noch die Meldungen der Schritte davor
    expect(await client.texts('.toast:first-child button')).toEqual(['Rückgängig', 'Anzeigen'])
    await shots('verknuepft-verschoben')
    const [, ...rest] = days.map((day) => isoDate(day))
    expect(await starts()).toEqual([isoDate(addDays(monday, 2)), ...rest])

    await client.click('.toast [data-act="more"]')
    await client.waitForElements('.panel .lklist li', 3)

    await client.click('.tb .seg [data-area="findTime"]')
    await client.waitForElements('.zs ol li .ok', 2)
    expect(await client.texts('.zs [data-act="book"]')).toEqual(['Als Termin buchen …'])
    await shots('gebucht-verschoben')
  })

  it('fragt beim Löschen und löscht mit «Alle verknüpften» die ganze Gruppe', async () => {
    // «Anzeigen» führt in die Woche der Termine
    await client.click('.zs .booked button')
    await client.waitForElements('.panel [data-act="close"]')
    await client.click('.panel [data-act="close"]')
    await command('delete')

    await client.waitForElements('.dlg .lktimes li', 2)
    await shots('verknuepft-loeschen')
    await client.click('.dlg [data-answer="linked"]')

    await client.waitFor('alle gelöscht', async () => (await stored()).length === 0)
    await client.click('.toast [data-act="undo"]')
    await client.waitFor('alle zurück', async () => (await stored()).length === 3)
  })
})
