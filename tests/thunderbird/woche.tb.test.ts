import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { CalendarItems } from '../../src/core/calendar/types'
import { formatDayFull } from '../../src/core/format/format'
import { atMinutes, isoDate } from '../../src/core/time/days'
import { addDays, startOfWeek } from '../../src/core/time/week'
import { ics, icsEvent, icsTask } from '../support/ics'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let thunderbird: RunningThunderbird
let client: CalendarClient
let workId: string
let privateId: string

const monday = startOfWeek(Date.now())
const day = (offset: number, hour = 0, minute = 0) =>
  atMinutes(addDays(monday, offset), hour * 60 + minute)

beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new CalendarClient(thunderbird)
  workId = await client.createCalendar('Arbeit', '#1f6feb')
  privateId = await client.createCalendar('Privat', '#1a7f37')
  await client.addIcs(
    workId,
    ics(
      icsEvent({
        uid: 'offerte',
        title: 'Offerte besprechen',
        startMs: day(1, 8, 30),
        endMs: day(1, 9, 30),
      }),
      icsEvent({
        uid: 'messe',
        title: 'Messe Luzern',
        startMs: day(3),
        endMs: day(5),
        isAllDay: true,
      }),
      icsEvent({
        uid: 'serie',
        title: 'Stand-up',
        startMs: day(0, 9),
        endMs: day(0, 9, 15),
        extra: ['RRULE:FREQ=DAILY;COUNT=3'],
      }),
      icsTask({
        uid: 'rueckruf',
        title: 'Rückruf Herr Aebi',
        startMs: day(1, 11),
        endMs: day(1, 11, 15),
      }),
      icsTask({ uid: 'belege', title: 'Belege ordnen' }),
    ),
  )
  await client.addIcs(
    privateId,
    ics(icsEvent({ uid: 'zahnarzt', title: 'Zahnarzt', startMs: day(1, 16), endMs: day(1, 17) })),
  )
  await client.openCalendarWeek()
})
afterAll(async () => {
  await thunderbird?.stop()
})

const block = (title: string) =>
  client.page<{ top: string; color: string; time: string; classes: string } | null>(`
    const el = [...content.document.querySelectorAll('.blk')]
      .find((b) => b.querySelector('.bt').textContent === ${JSON.stringify(title)});
    return el && {
      top: el.style.top,
      color: el.style.getPropertyValue('--c'),
      time: el.querySelector('.tm').textContent,
      classes: el.className,
    };
  `)

describe('Woche im echten Thunderbird', () => {
  it('zeigt Termine, Aufgaben und Vorkommen einer Serie aus Thunderbirds Kalendern', async () => {
    await client.waitForElements('.blk', 6)

    expect((await client.texts('.blk .bt')).sort()).toEqual([
      'Offerte besprechen',
      'Rückruf Herr Aebi',
      'Stand-up',
      'Stand-up',
      'Stand-up',
      'Zahnarzt',
    ])
    expect(await block('Offerte besprechen')).toMatchObject({
      top: '374px',
      color: '#1f6feb',
      time: '08:30–09:30',
    })
    expect((await block('Zahnarzt'))?.color).toBe('#1a7f37')
    expect((await block('Rückruf Herr Aebi'))?.classes).toContain('tk')
    await client.screenshot('woche.png')
  })

  it('zieht den mehrtägigen Termin als einen Balken durch', async () => {
    const bar = await client.page<string>(
      'return content.document.querySelector(".wka .bar").style.gridColumn',
    )

    expect(bar).toBe('4 / span 2')
  })

  it('zeigt eine Änderung aus Thunderbird, ohne dass der Tab neu geladen wird', async () => {
    await client.addIcs(
      privateId,
      ics(icsEvent({ uid: 'turnen', title: 'Turnen', startMs: day(3, 19), endMs: day(3, 20, 30) })),
    )

    await client.waitFor('neuer Termin im Tab', async () => (await block('Turnen')) !== null)
    expect((await block('Turnen'))?.time).toBe('19:00–20:30')
  })

  it('zeigt nach dem erneuten Öffnen sofort den Stand vom letzten Mal', async () => {
    await client.closeCalendarTab()
    await client.openCalendarTab()
    await client.waitForElements('.blk', 7)

    const snapshot = await client.page<{ weeks: number; calendars: number }>(`
      const stored = await content.wrappedJSObject.messenger.storage.local.get('startSnapshot');
      const value = JSON.parse(JSON.stringify(stored.startSnapshot));
      return { weeks: value.cache.weeks.length, calendars: value.calendars.length };
    `)

    expect(snapshot.weeks).toBe(1)
    expect(snapshot.calendars).toBeGreaterThanOrEqual(2)
  })

  it('blättert zur nächsten Woche und zurück zu heute', async () => {
    const title = () => client.texts('.tb .ttl').then(([text]) => text)
    const current = await title()

    await client.click('.tb [aria-label="Weiter"]')
    await client.waitFor('andere Woche', async () => (await title()) !== current)
    expect(await client.texts('.blk')).toEqual([])

    await client.click('.tb .nav-today')
    await client.waitForElements('.blk', 7)
    expect(await title()).toBe(current)
  })

  it('zeigt links die Monate mit Farbstufen und die ungeplanten Aufgaben', async () => {
    const tuesday = isoDate(day(1))
    await client.waitForElements(`.mini .md.h2[data-date="${tuesday}"]`)

    expect(await client.texts('.mini .mg')).toHaveLength(2)
    expect(await client.texts('.mini .md.w')).toHaveLength(7)
    expect(await client.texts('.tasks [data-section="unscheduled"] .card .bt')).toEqual([
      'Belege ordnen',
    ])
  })

  it('zeigt dieselben Einträge in den Tagesspalten als Karten', async () => {
    await client.click('.tb [data-view="dayColumns"]')
    await client.waitForElements('.dcol', 7)

    const tuesday = await client.page<string[]>(`
      const column = content.document.querySelectorAll('.dcol')[1];
      return [...column.querySelectorAll('.card .bt')].map((el) => el.textContent);
    `)
    expect(tuesday).toEqual(['Offerte besprechen', 'Stand-up', 'Rückruf Herr Aebi', 'Zahnarzt'])
    expect(await client.texts('.dcol.today .dhd b')).toHaveLength(1)
    await client.screenshot('tagesspalten.png')
  })

  it('zeigt den Monat mit Balken und dem heutigen Tag', async () => {
    await client.click('.tb [data-view="month"]')
    await client.waitForElements('.mow', 4)

    expect(await client.texts('.mc.t .n .ln')).toEqual([formatDayFull(Date.now())])
    expect(await client.texts('.mow .bar .bt')).toContain('Messe Luzern')
    await client.screenshot('monat.png')

    await client.click('.tb [data-view="week"]')
    await client.waitForElements('.blk', 7)
  })

  it('blendet einen Kalender aus und weiss das nach dem erneuten Öffnen noch', async () => {
    const titles = () => client.texts('.blk .bt')
    await client.click(`.calrow[data-calendar="${privateId}"] input`)
    await client.waitFor('ausgeblendet', async () => !(await titles()).includes('Zahnarzt'))

    await client.closeCalendarTab()
    await client.openCalendarTab()
    await client.waitForElements('.blk', 5)

    expect(await titles()).not.toContain('Zahnarzt')
    expect(await titles()).toContain('Offerte besprechen')

    await client.click(`.calrow[data-calendar="${privateId}"] input`)
    await client.waitFor('eingeblendet', async () => (await titles()).includes('Zahnarzt'))
  })

  it('hakt eine Aufgabe ab und speichert das in Thunderbirds Kalender', async () => {
    const isDone = async () => {
      const read = await client.api<CalendarItems[]>(
        `getItems(${day(0)}, ${day(7)}, ${JSON.stringify([workId])})`,
      )
      return read[0]?.items.find((item) => item.id === 'rueckruf')?.isCompleted
    }
    expect(await isDone()).toBe(false)

    await client.click('.blk[data-item="rueckruf"] .cb')

    await client.waitFor('abgehakt', async () => (await isDone()) === true)
    expect(await client.texts('.toast .msg')).toEqual(['Erledigt: Rückruf Herr Aebi'])
    // Erledigtes verlässt die Woche, bis rechts «Erledigte zeigen» gesetzt ist (K8.4)
    await client.waitFor(
      'ausgeblendet',
      async () => (await client.texts('.blk[data-item="rueckruf"]')).length === 0,
    )
    await client.screenshot('woche-aufgabenliste.png')
    await client.click('.tasks .tko [data-k="completedShown"]')
    expect(await client.waitForElements('.blk.done .bt')).toEqual(['Rückruf Herr Aebi'])
    await client.setDark(true)
    await client.screenshot('woche-aufgabenliste-dunkel.png')
    await client.setDark(false)
  })
})
