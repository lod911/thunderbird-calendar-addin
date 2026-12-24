// K4.3: das Fenster der Erinnerungen im echten Thunderbird (V40, V77, V126, V139). Alles
// erfunden. Fällig macht Thunderbird selbst: Ein Eintrag in 20 Minuten mit Vorlauf 30 Minuten.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { CalendarItems, Item } from '../../src/core/calendar/types'
import { atMinutes, MINUTE_MS, startOfDay } from '../../src/core/time/days'
import { addDays } from '../../src/core/time/week'
import { ics, icsEvent, icsTask } from '../support/ics'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let thunderbird: RunningThunderbird
let client: CalendarClient
let calendarId: string

/** Auf die volle Minute, wie Thunderbird sie speichert */
const soon = Math.ceil((Date.now() + 20 * MINUTE_MS) / MINUTE_MS) * MINUTE_MS
const soonDay = startOfDay(soon)
const alarm = (trigger: string) => [
  'BEGIN:VALARM',
  'ACTION:DISPLAY',
  `TRIGGER:${trigger}`,
  'DESCRIPTION:Erinnerung',
  'END:VALARM',
]
const MEETING = icsEvent({
  uid: 'sitzung',
  title: 'Sitzung',
  startMs: soon,
  endMs: soon + 90 * MINUTE_MS,
  extra: alarm('-PT30M'),
})
const TASK = icsTask({
  uid: 'belege',
  title: 'Belege einreichen',
  startMs: soon,
  endMs: soon + 30 * MINUTE_MS,
  extra: ['DESCRIPTION:Ordner «Spesen»', ...alarm('-PT30M')],
})
/** In knapp zwei Tagen, mit Vorlauf zwei Tage: schon fällig, aber sicher nicht heute */
const LATER = icsEvent({
  uid: 'messe',
  title: 'Messe',
  startMs: soon + 47 * 60 * MINUTE_MS,
  endMs: soon + 48 * 60 * MINUTE_MS,
  extra: alarm('-P2D'),
})

const due = () => client.api<Item[]>('getReminders()')
const titles = () => client.inReminderWindow(() => client.texts('.rem .rt'))
const windowOpen = () =>
  client.waitFor('Fenster der Erinnerungen offen', () => client.isReminderWindowOpen())
const windowClosed = (timeoutMs = 15_000) =>
  client.waitFor(
    'Fenster der Erinnerungen zu',
    async () => !(await client.isReminderWindowOpen()),
    timeoutMs,
  )
const stored = async (id: string): Promise<Item | undefined> =>
  (await client.api<CalendarItems[]>(`getItems(${soonDay}, ${addDays(soonDay, 9)})`))
    .flatMap((result) => result.items)
    .find((entry) => entry.id === id)
const inCard = (title: string, selector: string) =>
  client.inReminderWindow(() =>
    client.page<boolean>(`
      const card = [...content.document.querySelectorAll('.rem')].find(
        (candidate) => candidate.querySelector('.rt')?.textContent === ${JSON.stringify(title)});
      const target = card?.querySelector(${JSON.stringify(selector)});
      target?.click();
      return Boolean(target);
    `),
  )
const setTakeover = (isOn: boolean) =>
  client.page(`
    const { storage } = content.wrappedJSObject.messenger;
    const { settings } = await storage.local.get('settings');
    await storage.local.set({ settings: { ...(settings ?? {}), takeover: ${isOn} } });
  `)
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new CalendarClient(thunderbird)
  // Thunderbirds eigenes Fenster bleibt in dieser Prüfung zu; das regelt später die Übernahme
  await client.chrome(`
    Services.prefs.setBoolPref('calendar.alarms.show', false);
    Services.prefs.setBoolPref('calendar.alarms.playsound', false);
  `)
  calendarId = await client.createCalendar('Arbeit', '#1f6feb')
  await client.openCalendarTab()
})
afterAll(async () => {
  await thunderbird?.stop()
})

describe('Erinnerungen von Thunderbird', () => {
  it('liefert, was Thunderbird als fällig meldet', async () => {
    await client.addIcs(calendarId, ics(MEETING))

    const list = await client.waitFor('Erinnerung fällig', async () => {
      const found = await due()
      return found.length > 0 ? found : null
    })

    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({
      id: 'sitzung',
      calendarId,
      title: 'Sitzung',
      startMs: soon,
      reminders: [{ minutesBefore: 30 }],
    })
  })

  it('zeigt ohne die Übernahme kein Fenster: Thunderbird meldet selbst (V77)', async () => {
    await pause(1500)

    expect(await client.isReminderWindowOpen()).toBe(false)
  })
})

describe('Fenster der Erinnerungen im echten Thunderbird', () => {
  it('erscheint mit der Übernahme und zeigt die fällige Erinnerung', async () => {
    await setTakeover(true)

    await windowOpen()
    await client.inReminderWindow(async () => {
      await client.waitForElements('.rem')
      expect(await client.texts('.rem .rh')).toEqual(['Erinnerung · Termin'])
      expect(await client.texts('.rem .rt')).toEqual(['Sitzung'])
      expect((await client.texts('.rem .tm'))[0]).toMatch(/, \d\d:\d\d–\d\d:\d\d$/)
      expect(await client.texts('.rem .acts button')).toEqual([
        'Nächster Tag, 08:00',
        'In 3 Tagen, 08:00',
        'Nächste Woche, 08:00',
        'Öffnen',
      ])
    })
  })

  it('bleibt ein einziges Fenster: Die neue Erinnerung steht zuoberst, mit Notiz', async () => {
    await client.addIcs(calendarId, ics(TASK))

    await client.waitFor('zwei Erinnerungen', async () => (await titles()).length === 2)
    expect(await titles()).toEqual(['Belege einreichen', 'Sitzung'])
    expect(await client.reminderWindowCount()).toBe(1)
    await client.inReminderWindow(async () => {
      expect(await client.texts('.rem .rh')).toEqual([
        'Erinnerung · Aufgabe',
        'Erinnerung · Termin',
      ])
      expect(await client.texts('.rem .rn')).toEqual(['Ordner «Spesen»'])
      expect((await client.texts('.rem .acts button'))[0]).toBe('Erledigt')
    })
    await client.screenshotReminderWindow('erinnerung-zwei.png')
  })

  it('«Erledigt» hakt die Aufgabe ab; ihre Erinnerung verschwindet', async () => {
    expect(await inCard('Belege einreichen', '[data-act="done"]')).toBe(true)

    await client.waitFor('eine Erinnerung', async () => (await titles()).length === 1)
    expect(await titles()).toEqual(['Sitzung'])
    expect((await stored('belege'))?.isCompleted).toBe(true)
    expect((await due()).map((entry) => entry.id)).toEqual(['sitzung'])
    expect(await client.inReminderWindow(() => client.texts('.toast .msg'))).toEqual([
      'Erledigt: Belege einreichen',
    ])
  })

  it('«Nächster Tag, 08:00» verlegt den Termin; die Dauer bleibt, das Fenster schliesst', async () => {
    expect(await inCard('Sitzung', '[data-act="shift-next"]')).toBe(true)

    await client.waitFor('Termin verlegt', async () => (await stored('sitzung'))?.startMs !== soon)
    const moved = atMinutes(addDays(soonDay, 1), 8 * 60)
    expect(await stored('sitzung')).toMatchObject({
      startMs: moved,
      endMs: moved + 90 * MINUTE_MS,
    })
    expect(await due()).toEqual([])
    // Leer und die Meldung vorbei: Das Fenster hat nichts mehr zu zeigen
    await windowClosed(20_000)
  })

  it('das Kreuz verwirft die Erinnerung in Thunderbird', async () => {
    await client.addIcs(calendarId, ics(TASK.replace('UID:belege', 'UID:spesen')))
    await windowOpen()
    await client.waitFor('Erinnerung im Fenster', async () => (await titles()).length === 1)
    await client.setDark(true)
    await client.screenshotReminderWindow('erinnerung-dunkel.png')
    await client.setDark(false)

    expect(await inCard('Belege einreichen', '[data-act="dismiss"]')).toBe(true)

    await windowClosed()
    expect(await due()).toEqual([])
    expect(await client.storedIcs(calendarId, 'spesen')).toContain('X-MOZ-LASTACK')
    expect((await stored('spesen'))?.isCompleted).toBe(false)
  })

  it('«Öffnen» zeigt Späteres im Bereich Planen, in seiner Woche und gewählt (V139)', async () => {
    await client.addIcs(calendarId, ics(LATER))
    await windowOpen()
    await client.waitFor('Erinnerung im Fenster', async () => (await titles()).length === 1)

    expect(await inCard('Messe', '[data-act="open"]')).toBe(true)

    await windowClosed()
    await client.waitFor('Kalender-Tab vorn', () => client.isCalendarTabShown())
    expect((await client.waitForElements('.blk.sel'))[0]).toContain('Messe')
    expect(await client.texts('.tb .seg [aria-pressed="true"]')).toContain('Planen')
    expect(await due()).toEqual([])
  })

  it('erscheint nicht mehr, sobald die Übernahme wieder aus ist', async () => {
    await setTakeover(false)
    await client.addIcs(calendarId, ics(MEETING.replace('UID:sitzung', 'UID:nachtrag')))
    await client.waitFor('Erinnerung fällig', async () => (await due()).length === 1)
    await pause(1500)

    expect(await client.isReminderWindowOpen()).toBe(false)
  })
})
