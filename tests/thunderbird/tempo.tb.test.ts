// Tempo-Messung an der Testmenge. Läuft nur auf Wunsch, weil das Füllen des Profils dauert:
//   npm run build && TB_TEMPO=1 npx vitest run --project thunderbird tempo
// Die Zahlen landen in artifacts/thunderbird/tempo.json.
import fs from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { packXpi } from '../../scripts/pack-xpi'
import { MINUTE_MS } from '../../src/core/time/days'
import { ics, icsEvent, icsLocal, icsMessage } from '../support/ics'
import { createTestSet } from '../support/test-set'
import { CalendarClient } from './calendar-client'
import { ADDON_DIR, ARTIFACTS_DIR, type RunningThunderbird, startThunderbird } from './thunderbird'

const DAY = 86_400_000
const RUNS = 10
// Grenzwerte mit Abstand zu den Zahlen vom 2026-12-24 (Woche 119 ms, Monat 285 ms,
// offene Aufgaben 64 ms). Sie fangen Rückschritte ab, nicht Schwankungen des Rechners.
// Über die Oberfläche gelten die Ziele des Vorhabens: Tab sichtbar in 0,3 s, Blättern in 0,1 s.
// Der Sprung in einen ungelesenen Monat muss Thunderbird erst fragen; er hat darum mehr Zeit.
const LIMITS_MS = {
  week: 400,
  month: 1500,
  openTasks: 400,
  linkedFirst: 3000,
  linked: 50,
  tabShown: 300,
  paging: 100,
  monthJump: 600,
  today: 300,
  findPaging: 100,
  commands: 100,
  card: 100,
  smallWindow: 300,
  dragMedian: 16,
  dragMax: 50,
}
/** Die Ziele des Vorhabens (V185); der Bericht nennt zu jeder Messung, ob das Ziel erreicht ist */
const TARGETS_MS = { shown: 300, paging: 100, smallWindow: 300 }

interface Reading {
  ms: number
  items: number
}
interface Summary {
  medianMs: number
  maxMs: number
  items: number
}

const median = (values: number[]) =>
  values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0
const summarize = (readings: Reading[]): Summary => ({
  medianMs: Math.round(median(readings.map(({ ms }) => ms))),
  maxMs: Math.round(Math.max(...readings.map(({ ms }) => ms))),
  items: Math.round(median(readings.map(({ items }) => items))),
})

let thunderbird: RunningThunderbird
let client: CalendarClient
const report: Record<string, unknown> = {}

/** Ein Aufruf von calendarData aus der Seite des Kalender-Tabs, gemessen wie ihn die Seite erlebt */
const measure = (call: string) =>
  client.page<Reading>(
    `const page = content.wrappedJSObject;
     const begin = page.performance.now();
     const results = await page.messenger.calendarData.${call};
     const ms = page.performance.now() - begin;
     const plain = JSON.parse(page.JSON.stringify(results));
     return { ms, items: plain.reduce((sum, result) => sum + result.items.length, 0) };`,
    60_000,
  )
/**
 * Klickt und misst in der Seite, bis der Titel gewechselt hat, Einträge des neuen Zeitraums
 * stehen und das Bild gezeichnet ist.
 */
const pressAndWait = (selector: string, ready = '.blk, .bar') =>
  client.page<number>(
    `const doc = content.document;
     const button = doc.querySelector(${JSON.stringify(selector)});
     if (!button) throw new Error('Nicht gefunden: ' + ${JSON.stringify(selector)});
     const title = () => doc.querySelector('.tb .ttl').textContent;
     const before = title();
     const frame = () => new Promise((resolve) => content.requestAnimationFrame(resolve));
     const begin = content.performance.now();
     button.click();
     for (let tries = 0; tries < 600; tries++) {
       await frame();
       if (title() !== before && doc.querySelector(${JSON.stringify(ready)})) break;
     }
     return content.performance.now() - begin;`,
    60_000,
  )
const mondayMs = (week: number) =>
  client.page<number>(`return new content.Date(2027, 2, 1 + ${week * 7}).getTime()`)
/**
 * Löst in der Seite etwas aus und misst, bis `ready` (ein Ausdruck in der Seite, `doc` ist das
 * Dokument) wahr und das Bild gezeichnet ist.
 */
const timeUntil = (act: string, ready: string) =>
  client.page<number>(
    `const doc = content.document;
     const frame = () => new Promise((resolve) => content.requestAnimationFrame(resolve));
     const begin = content.performance.now();
     ${act};
     for (let tries = 0; tries < 600; tries++) {
       await frame();
       if (${ready}) break;
     }
     return content.performance.now() - begin;`,
    60_000,
  )
/** Trägt Median und längsten Lauf in den Bericht ein, samt Ziel und ob es erreicht ist */
function record(name: string, readings: number[], targetMs: number, more: object = {}) {
  const result = {
    medianMs: Math.round(median(readings)),
    maxMs: Math.round(Math.max(...readings)),
    runs: readings.length,
    targetMs,
    isMet: median(readings) <= targetMs,
    ...more,
  }
  report[name] = result
  return result
}
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

// Erfunden; es wird nichts gesendet und nichts empfangen
const PLAIN_MAIL = {
  messageId: 'tempo-offerte@example.com',
  subject: 'Offerte Dach',
  from: 'Petra Keller <petra.keller@example.com>',
  date: new Date(Date.now() - 2 * 3_600_000),
  body: 'Guten Tag\r\n\r\nAnbei die Offerte.\r\n\r\nPetra Keller',
}
const INVITATION = [
  'BEGIN:VEVENT',
  'UID:tempo-workshop',
  'SUMMARY:Workshop',
  'DTSTAMP:20270105T080000Z',
  'SEQUENCE:0',
  `DTSTART:${icsLocal(new Date(2027, 3, 13, 10).getTime())}`,
  `DTEND:${icsLocal(new Date(2027, 3, 13, 11).getTime())}`,
  'ORGANIZER;CN=Rita Beispiel:mailto:rita@example.com',
  'ATTENDEE;CN=Ben Muster;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:ben.muster@example.com',
  'END:VEVENT',
].join('\r\n')
const INVITATION_MAIL = {
  messageId: 'tempo-workshop@example.com',
  subject: 'Workshop',
  from: 'Rita Beispiel <rita@example.com>',
  date: new Date(Date.now() - 3_600_000),
  body: 'Hallo Ben\n\nDie Einzelheiten stehen in der Einladung.\n\nGruss, Rita',
  calendar: { method: 'REQUEST', ics: icsMessage('REQUEST', INVITATION) },
}
const mailWindowClosed = () =>
  client.waitFor('Fenster bei der Mail zu', async () => !(await client.isMailWindowOpen()))

describe.skipIf(!process.env.TB_TEMPO)('Tempo an der Testmenge', () => {
  beforeAll(async () => {
    thunderbird = await startThunderbird()
    client = new CalendarClient(thunderbird)
    await client.openCalendarTab()
    const begin = Date.now()
    const calendars: { id: string; name: string; entries: number; series: number }[] = []
    for (const calendar of createTestSet()) {
      const id = await client.createCalendar(calendar.name, calendar.color)
      await client.addIcs(id, calendar.ics, 900_000)
      calendars.push({
        id,
        name: calendar.name,
        entries: calendar.entries,
        series: calendar.series,
      })
    }
    report.thunderbird = thunderbird.version
    report.fillSeconds = Math.round((Date.now() - begin) / 1000)
    report.calendars = calendars
  }, 1_800_000)

  afterAll(async () => {
    fs.mkdirSync(ARTIFACTS_DIR, { recursive: true })
    fs.writeFileSync(path.join(ARTIFACTS_DIR, 'tempo.json'), `${JSON.stringify(report, null, 2)}\n`)
    console.info(JSON.stringify(report, null, 2))
    await thunderbird?.stop()
  })

  it('liest eine Woche', async () => {
    const readings: Reading[] = []
    for (let week = 0; week < RUNS; week++) {
      const start = await mondayMs(week)
      readings.push(await measure(`getItems(${start}, ${start + 7 * DAY})`))
    }
    // Der erste Aufruf nach dem Start trägt das Aufwärmen
    report.weekFirst = readings[0]
    report.week = summarize(readings.slice(1))

    expect(summarize(readings.slice(1)).medianMs).toBeLessThan(LIMITS_MS.week)
  })

  it('liest dieselbe Woche ein zweites Mal', async () => {
    const start = await mondayMs(0)
    const readings: Reading[] = []
    for (let run = 0; run < RUNS; run++) {
      readings.push(await measure(`getItems(${start}, ${start + 7 * DAY})`))
    }
    report.weekRepeated = summarize(readings)

    expect(summarize(readings).medianMs).toBeLessThan(LIMITS_MS.week)
  })

  it('sucht eine Gruppe verknüpfter Termine über alle Kalender', async () => {
    const readings: Reading[] = []
    for (let run = 0; run < RUNS; run++) readings.push(await measure(`getLinked('gibt-es-nicht')`))
    // Das erste Mal liest alle Termine, danach führt der Beobachter das Verzeichnis nach
    report.linkedFirst = readings[0]
    report.linked = summarize(readings.slice(1))

    expect(readings[0]?.ms).toBeLessThan(LIMITS_MS.linkedFirst)
    expect(summarize(readings.slice(1)).medianMs).toBeLessThan(LIMITS_MS.linked)
  })

  it('liest einen Monat (sechs Wochen im Raster)', async () => {
    const readings: Reading[] = []
    for (let month = 0; month < RUNS; month++) {
      const start = await mondayMs(month * 4)
      readings.push(await measure(`getItems(${start}, ${start + 42 * DAY})`))
    }
    report.month = summarize(readings)

    expect(summarize(readings).medianMs).toBeLessThan(LIMITS_MS.month)
  })

  it('liest die offenen Aufgaben', async () => {
    const readings: Reading[] = []
    for (let run = 0; run < RUNS; run++) readings.push(await measure('getTasks("open")'))
    report.openTasks = summarize(readings)

    expect(summarize(readings).items).toBe(500)
    expect(summarize(readings).medianMs).toBeLessThan(LIMITS_MS.openTasks)
  })

  // Über die Oberfläche, wie der User es erlebt (V6, V114)
  it('zeigt den Tab beim Öffnen sofort, mit dem Stand vom letzten Mal', async () => {
    const shown: number[] = []
    for (let run = 0; run < RUNS; run++) {
      await client.closeCalendarTab()
      await client.openCalendarTab()
      await client.waitForElements('.blk')
      shown.push(
        await client.page<number>(
          `return content.performance.getEntriesByName('linus-kalender-sichtbar')[0]?.startTime ?? -1`,
        ),
      )
    }
    record('tabShown', shown, TARGETS_MS.shown)

    expect(Math.min(...shown)).toBeGreaterThan(0)
    expect(median(shown)).toBeLessThan(LIMITS_MS.tabShown)
  })

  it('blättert mit «Weiter» und «Zurück» ohne spürbares Warten', async () => {
    const readings: number[] = []
    for (let run = 0; run < RUNS; run++) {
      readings.push(await pressAndWait(`.tb [aria-label="${run % 3 === 2 ? 'Zurück' : 'Weiter'}"]`))
    }
    record('paging', readings, TARGETS_MS.paging)

    expect(median(readings)).toBeLessThan(LIMITS_MS.paging)
  })

  it('blättert in den Tagesspalten und im Monat (V185)', async () => {
    const page = async (view: string, ready: string) => {
      await client.click(`.tb [data-view="${view}"]`)
      await client.waitForElements(ready)
      const readings: number[] = []
      for (let run = 0; run < RUNS; run++) {
        const label = run % 3 === 2 ? 'Zurück' : 'Weiter'
        readings.push(await pressAndWait(`.tb [aria-label="${label}"]`, ready))
      }
      return readings
    }

    const days = record(
      'pagingDayColumns',
      await page('dayColumns', '.dcol .card'),
      TARGETS_MS.paging,
    )
    const month = record('pagingMonth', await page('month', '.mo .bar'), TARGETS_MS.paging)
    await client.click('.tb [data-view="week"]')
    await client.waitForElements('.blk, .bar')

    expect(days.medianMs).toBeLessThan(LIMITS_MS.paging)
    expect(month.medianMs).toBeLessThan(LIMITS_MS.paging)
  })

  it('springt mit den Pfeilen der Monatsleiste in einen Monat, der noch nicht gelesen ist', async () => {
    const readings: number[] = []
    for (let run = 0; run < RUNS; run++) {
      readings.push(await pressAndWait('.mini [aria-label="Nächster Monat"]'))
    }
    record('monthJump', readings, TARGETS_MS.shown)

    expect(median(readings)).toBeLessThan(LIMITS_MS.monthJump)
  })

  it('wechselt in den Bereich Heute, bis die Liste des Tages steht (V140)', async () => {
    const readings: number[] = []
    for (let run = 0; run < RUNS; run++) {
      readings.push(
        await timeUntil(
          `doc.querySelector('.tb .seg [data-area="today"]').click()`,
          `doc.querySelector('.hl .hrow')`,
        ),
      )
      if (run === RUNS - 1) break
      await client.click('.tb .seg [data-area="plan"]')
      await client.waitForElements('.blk, .bar')
    }
    record('today', readings, TARGETS_MS.shown, { rows: (await client.texts('.hl .hrow')).length })

    expect(median(readings)).toBeLessThan(LIMITS_MS.today)
  })

  it('blättert in Zeit finden wochenweise, bis Besetztes und Freies stehen (V153)', async () => {
    await client.click('.tb .seg [data-area="findTime"]')
    await client.waitForElements('.zg .fc', 7)
    const readings: number[] = []
    for (let run = 0; run < RUNS; run++) {
      const label = run % 3 === 2 ? 'Vorige Woche' : 'Nächste Woche'
      readings.push(await pressAndWait(`.tb [aria-label="${label}"]`, '.zg .busy'))
    }
    record('findPaging', readings, TARGETS_MS.paging, {
      busyBlocks: (await client.texts('.zg .busy')).length,
    })

    expect(median(readings)).toBeLessThan(LIMITS_MS.findPaging)
  })

  it('öffnet das Befehlsmenü im Kalender-Tab (V166)', async () => {
    await client.click('.tb .seg [data-area="plan"]')
    await client.waitForElements('.blk, .bar')
    const readings: number[] = []
    for (let run = 0; run < RUNS; run++) {
      readings.push(
        await timeUntil(
          `doc.querySelector('.tb [data-act="commands"]').click()`,
          `doc.querySelector('.pal [role="option"]')`,
        ),
      )
      await client.page(
        `content.document.querySelector('.pal input.q').dispatchEvent(
          new content.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));`,
      )
      await client.waitFor(
        'Befehlsmenü zu',
        async () => (await client.texts('.pal [role="option"]')).length === 0,
      )
    }
    record('commandsInTab', readings, TARGETS_MS.paging)

    expect(median(readings)).toBeLessThan(LIMITS_MS.commands)
  })

  // Die Zeit, die das Add-in je Mausbewegung braucht: vom Ereignis bis zum fertigen Layout
  // (`work`) und bis nach dem nächsten Bild (`frame`). Was der Bildschirm danach noch braucht,
  // misst niemand; das beurteilt der User.
  it('zieht einen Termin ohne Ruckeln durch die Woche (V185)', async () => {
    const result = await client.page<{ work: number[]; frames: number[]; isDragging: boolean }>(
      `const doc = content.document;
       const block = [...doc.querySelectorAll('.tgc .blk')].find((candidate) => {
         const box = candidate.getBoundingClientRect();
         return doc.elementFromPoint(box.left + 8, box.top + 6)?.closest('.blk') === candidate;
       });
       if (!block) throw new Error('Kein sichtbarer Termin im Raster');
       const fire = (type, x, y, target) => target.dispatchEvent(new content.PointerEvent(type, {
         bubbles: true, cancelable: true, clientX: x, clientY: y,
         button: 0, pointerId: 1, isPrimary: true,
       }));
       const frame = () => new Promise((resolve) => content.requestAnimationFrame(resolve));
       const afterFrame = () => new Promise((resolve) => content.setTimeout(resolve, 0));
       const box = block.getBoundingClientRect();
       const columns = [...doc.querySelectorAll('.tgc')].map((column) => column.getBoundingClientRect());
       const low = Math.min(content.innerHeight - 30, box.top + 160);
       fire('pointerdown', box.left + 8, box.top + 6, block);
       const work = [];
       const frames = [];
       let isDragging = false;
       for (let step = 0; step < 60; step++) {
         const column = columns[step % columns.length];
         const x = column.left + column.width / 2;
         const y = box.top + 6 + ((step * 23) % Math.max(1, low - box.top - 6));
         await frame();
         const begin = content.performance.now();
         fire('pointermove', x, y, doc.body);
         void doc.body.offsetHeight;
         work.push(content.performance.now() - begin);
         await afterFrame();
         frames.push(content.performance.now() - begin);
         isDragging ||= doc.body.classList.contains('dragging');
       }
       fire('pointercancel', box.left + 8, box.top + 6, doc.body);
       return { work, frames, isDragging };`,
      60_000,
    )
    // Der erste Schritt legt das gezogene Abbild an
    const work = result.work.slice(1)
    const frames = result.frames.slice(1)
    report.drag = {
      moves: work.length,
      workMedianMs: Number(median(work).toFixed(2)),
      workMaxMs: Number(Math.max(...work).toFixed(2)),
      frameMedianMs: Number(median(frames).toFixed(2)),
      frameMaxMs: Number(Math.max(...frames).toFixed(2)),
      firstMoveMs: Number((result.frames[0] ?? 0).toFixed(2)),
      targetMedianMs: LIMITS_MS.dragMedian,
      targetMaxMs: LIMITS_MS.dragMax,
      isMet: median(frames) <= LIMITS_MS.dragMedian && Math.max(...frames) <= LIMITS_MS.dragMax,
    }

    expect(result.isDragging).toBe(true)
    expect(median(frames)).toBeLessThanOrEqual(LIMITS_MS.dragMedian)
    expect(Math.max(...frames)).toBeLessThanOrEqual(LIMITS_MS.dragMax)
  })

  it('misst je Kalender einzeln, was Thunderbird für eine Woche braucht', async () => {
    const start = await mondayMs(0)
    const calendars = report.calendars as { id: string; name: string }[]
    const perCalendar = []
    for (const calendar of calendars) {
      const readings = await client.readCalendar(calendar.id, start, start + 7 * DAY, RUNS)
      perCalendar.push({ ...calendar, id: undefined, ...summarize(readings) })
    }
    report.weekPerCalendar = perCalendar

    expect(perCalendar).toHaveLength(10)
  })

  // Ab hier im Mail-Tab
  it('zeigt die Karte in der Mail, sobald die Mail geladen ist (V145)', async () => {
    await client.addMail(PLAIN_MAIL)
    await client.addMail(INVITATION_MAIL)
    // Woraus die Zeit besteht: jeder Aufruf hinter der Karte einzeln, aus der Seite des Tabs
    const mailId = await client.messageNumber(INVITATION_MAIL.messageId)
    const day = new Date(2027, 3, 13).getTime()
    const calls = {
      inlineParts: `messages.listInlineTextParts(${mailId})`,
      readInvitation: `calendarData.readInvitation(${mailId}, ${JSON.stringify(INVITATION_MAIL.calendar.ics)})`,
      listCalendars: 'calendarData.listCalendars()',
      settings: 'storage.local.get("settings")',
      dayItems: `calendarData.getItems(${day}, ${day + DAY})`,
    }
    const parts: Record<string, number> = {}
    for (const [name, call] of Object.entries(calls)) {
      const times = await client.page<number[]>(
        `const page = content.wrappedJSObject;
         const times = [];
         for (let run = 0; run < ${RUNS}; run++) {
           const begin = page.performance.now();
           await page.messenger.${call};
           times.push(page.performance.now() - begin);
         }
         return times;`,
        60_000,
      )
      parts[name] = Math.round(median(times))
    }
    report.cardParts = parts
    await client.showMail(INVITATION_MAIL.subject)
    await client.waitForCard()
    const readings: number[] = []
    for (let run = 0; run < RUNS; run++) {
      await client.showMail(PLAIN_MAIL.subject)
      readings.push(await client.timeCard(INVITATION_MAIL.subject))
    }
    record('card', readings, TARGETS_MS.paging)

    expect(median(readings)).toBeLessThan(LIMITS_MS.card)
  })

  it('zeigt das Fenster bei der Mail (V185: kleine Fenster in 0,3 s)', async () => {
    await client.showMail(PLAIN_MAIL.subject)
    const readings: number[] = []
    for (let run = 0; run < RUNS; run++) {
      await client.chooseMailAction('Termin')
      readings.push(await client.inMailWindow(() => client.shownAfterAction()))
      await client.closePopups('?mail=')
      await mailWindowClosed()
    }
    record('mailWindow', readings, TARGETS_MS.smallWindow)

    expect(median(readings)).toBeLessThan(LIMITS_MS.smallWindow)
  })

  it('zeigt das Befehlsmenü im Mail-Tab nach Ctrl+Shift+P', async () => {
    const readings: number[] = []
    for (let run = 0; run < RUNS; run++) {
      await client.pressCommandsShortcut()
      await client.waitFor('Fenster bei der Mail', () => client.isMailWindowOpen())
      readings.push(await client.inMailWindow(() => client.shownAfterAction()))
      await client.closePopups('?mail=')
      await mailWindowClosed()
    }
    record('commandsInMailTab', readings, TARGETS_MS.smallWindow)

    expect(median(readings)).toBeLessThan(LIMITS_MS.smallWindow)
  })

  it('zeigt die Meldung einer Schnellaktion', async () => {
    const readings: number[] = []
    for (let run = 0; run < RUNS; run++) {
      await client.quickMenu('list', {
        title: `Schnellaktionen für «${PLAIN_MAIL.subject}»`,
        choose: 'Aufgabe: nächster Tag, 08:00',
      })
      await client.waitFor('Fenster bei der Mail', () => client.isMailWindowOpen())
      readings.push(await client.inMailWindow(() => client.shownAfterAction()))
      await client.closePopups('?mail=')
      await mailWindowClosed()
    }
    record('quickActionNotice', readings, TARGETS_MS.smallWindow)

    expect(median(readings)).toBeLessThan(LIMITS_MS.smallWindow)
  })

  // Eine Erinnerung löst niemand von Hand aus. Gemessen wird ab dem Augenblick, in dem
  // Thunderbird sie meldet; daneben steht die Zeit ab dem Speichern des Eintrags, in der auch
  // steckt, was Thunderbird bis zu seiner Meldung braucht.
  it('zeigt das Fenster der Erinnerungen, sobald Thunderbird eine Erinnerung meldet', async () => {
    const calendarId = await client.createCalendar('Erinnerungen', '#bf8700')
    const soon = Math.ceil((Date.now() + 20 * MINUTE_MS) / MINUTE_MS) * MINUTE_MS
    await client.chrome(
      `const win = Services.wm.getMostRecentWindow('mail:3pane');
       win.linusTestAlarms = {};
       Cc['@mozilla.org/calendar/alarm-service;1'].getService(Ci.calIAlarmService).addObserver({
         QueryInterface: ChromeUtils.generateQI(['calIAlarmServiceObserver']),
         onAlarm(item) {
           win.linusTestAlarms[item.id] ??= Date.now();
         },
         onNotification() {},
         onRemoveAlarmsByItem() {},
         onRemoveAlarmsByCalendar() {},
         onAlarmsLoaded() {},
       });`,
    )
    const readings: number[] = []
    const sinceSaved: number[] = []
    for (let run = 0; run < RUNS; run++) {
      const entry = icsEvent({
        uid: `tempo-erinnerung-${run}`,
        title: `Sitzung ${run + 1}`,
        startMs: soon + run * MINUTE_MS,
        endMs: soon + (run + 30) * MINUTE_MS,
        extra: [
          'BEGIN:VALARM',
          'ACTION:DISPLAY',
          'TRIGGER:-PT1H',
          'DESCRIPTION:Erinnerung',
          'END:VALARM',
        ],
      })
      const began = Date.now()
      await client.addIcs(calendarId, ics(entry))
      await client.waitFor('Fenster der Erinnerungen', () => client.isReminderWindowOpen())
      const firedAt = await client.chrome<number>(
        `return Services.wm.getMostRecentWindow('mail:3pane').linusTestAlarms[arguments[0]];`,
        [`tempo-erinnerung-${run}`],
      )
      readings.push(await client.inReminderWindow(() => client.shownAfterAction(firedAt)))
      sinceSaved.push(await client.inReminderWindow(() => client.shownAfterAction(began)))
      await client.closePopups('?reminders=')
      await client.waitFor(
        'Fenster der Erinnerungen zu',
        async () => !(await client.isReminderWindowOpen()),
      )
      await pause(300)
    }
    record('reminderWindow', readings, TARGETS_MS.smallWindow, {
      sinceSavedMedianMs: Math.round(median(sinceSaved)),
      sinceSavedMaxMs: Math.round(Math.max(...sinceSaved)),
    })

    expect(median(readings)).toBeLessThan(LIMITS_MS.smallWindow)
  })
})

// V185: Der Start von Thunderbird mit und ohne Add-in, je fünf Starts im Wechsel, beide mit einem
// Profil, das schon einmal gestartet ist. Gemessen wird mit Thunderbirds eigener Uhr ab dem Start
// des Prozesses. Die Zahlen landen in artifacts/thunderbird/tempo-start.json.
describe.skipIf(!process.env.TB_TEMPO)('Start von Thunderbird mit und ohne Add-in', () => {
  const STARTS = 5

  interface Start {
    /** Thunderbirds eigene Marken, in ms seit dem Start des Prozesses */
    marks: Record<string, number>
    /** Das Hauptfenster ist fertig geladen */
    windowReadyMs: number
  }

  async function measureStart(profileDir: string, hasAddon: boolean): Promise<Start> {
    const running = await startThunderbird({ loadDevBuild: false, profileDir })
    try {
      const probe = new CalendarClient(running)
      if (hasAddon) {
        await probe.waitFor('übernommen', async () =>
          (await probe.shownInMainWindows(['#calendarButton']))[0]?.every((shown) => !shown),
        )
      }
      // Was Thunderbird nach dem Start noch nachholt, soll in den Marken stehen
      await pause(2000)
      return await probe.chrome<Start>(
        `const info = Services.startup.getStartupInfo();
         const begin = info.process.getTime();
         const marks = {};
         for (const [name, value] of Object.entries(info)) {
           if (value instanceof Date) marks[name] = value.getTime() - begin;
         }
         const win = Services.wm.getMostRecentWindow('mail:3pane');
         return { marks, windowReadyMs: win.performance.timing.loadEventEnd - begin };`,
      )
    } finally {
      await running.stop()
    }
  }

  it('hält den Start nicht auf (Unterschied im Median höchstens 0,1 s)', async () => {
    const xpi = path.join(ARTIFACTS_DIR, `tempo-start-${process.pid}.xpi`)
    await packXpi(ADDON_DIR, xpi)
    const plain = await startThunderbird({ loadDevBuild: false })
    await pause(3000)
    await plain.stop()
    const equipped = await startThunderbird({ loadDevBuild: false })
    await equipped.marionette.send('Addon:Install', { path: xpi, temporary: false })
    await pause(3000)
    await equipped.stop()

    const without: Start[] = []
    const withAddon: Start[] = []
    for (let run = 0; run < STARTS; run++) {
      without.push(await measureStart(plain.profileDir, false))
      withAddon.push(await measureStart(equipped.profileDir, true))
    }
    const summary = (starts: Start[], pick: (start: Start) => number | null | undefined) => {
      const values = starts.map(pick).filter((value): value is number => typeof value === 'number')
      return values.length === 0
        ? null
        : { medianMs: Math.round(median(values)), maxMs: Math.round(Math.max(...values)) }
    }
    const names = Object.keys(without[0]?.marks ?? {})
    const startReport = {
      thunderbird: plain.version,
      starts: STARTS,
      windowReady: {
        without: summary(without, (start) => start.windowReadyMs),
        with: summary(withAddon, (start) => start.windowReadyMs),
      },
      marks: Object.fromEntries(
        names.map((name) => [
          name,
          {
            without: summary(without, (start) => start.marks[name]),
            with: summary(withAddon, (start) => start.marks[name]),
          },
        ]),
      ),
      raw: { without, withAddon },
    }
    fs.mkdirSync(ARTIFACTS_DIR, { recursive: true })
    fs.writeFileSync(
      path.join(ARTIFACTS_DIR, 'tempo-start.json'),
      `${JSON.stringify(startReport, null, 2)}\n`,
    )
    console.info(JSON.stringify({ ...startReport, raw: undefined }, null, 2))

    const [plainReady, equippedReady] = [
      startReport.windowReady.without,
      startReport.windowReady.with,
    ]
    expect(plainReady).not.toBeNull()
    expect(equippedReady).not.toBeNull()
    expect((equippedReady?.medianMs ?? 0) - (plainReady?.medianMs ?? 0)).toBeLessThan(100)
  }, 600_000)
})
