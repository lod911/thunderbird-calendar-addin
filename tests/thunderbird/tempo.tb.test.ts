// Tempo-Messung an der Testmenge. Läuft nur auf Wunsch, weil das Füllen des Profils dauert:
//   npm run build && TB_TEMPO=1 npx vitest run --project thunderbird tempo
// Die Zahlen landen in artifacts/thunderbird/tempo.json.
import fs from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { packXpi } from '../../scripts/pack-xpi'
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
  tabShown: 300,
  paging: 100,
  monthJump: 600,
  today: 300,
  findPaging: 100,
}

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
    for (let run = 0; run < 5; run++) {
      await client.closeCalendarTab()
      await client.openCalendarTab()
      await client.waitForElements('.blk')
      shown.push(
        await client.page<number>(
          `return content.performance.getEntriesByName('linus-kalender-sichtbar')[0]?.startTime ?? -1`,
        ),
      )
    }
    report.tabShown = { medianMs: Math.round(median(shown)), maxMs: Math.round(Math.max(...shown)) }

    expect(Math.min(...shown)).toBeGreaterThan(0)
    expect(median(shown)).toBeLessThan(LIMITS_MS.tabShown)
  })

  it('blättert mit «Weiter» und «Zurück» ohne spürbares Warten', async () => {
    const readings: number[] = []
    for (let run = 0; run < RUNS; run++) {
      readings.push(await pressAndWait(`.tb [aria-label="${run % 3 === 2 ? 'Zurück' : 'Weiter'}"]`))
    }
    report.paging = {
      medianMs: Math.round(median(readings)),
      maxMs: Math.round(Math.max(...readings)),
    }

    expect(median(readings)).toBeLessThan(LIMITS_MS.paging)
  })

  it('springt mit den Pfeilen der Monatsleiste in einen Monat, der noch nicht gelesen ist', async () => {
    const readings: number[] = []
    for (let run = 0; run < 6; run++) {
      readings.push(await pressAndWait('.mini [aria-label="Nächster Monat"]'))
    }
    report.monthJump = {
      medianMs: Math.round(median(readings)),
      maxMs: Math.round(Math.max(...readings)),
    }

    expect(median(readings)).toBeLessThan(LIMITS_MS.monthJump)
  })

  it('wechselt in den Bereich Heute, bis die Liste des Tages steht (V140)', async () => {
    const readings: number[] = []
    for (let run = 0; run < 6; run++) {
      readings.push(
        await client.page<number>(
          `const doc = content.document;
           const frame = () => new Promise((resolve) => content.requestAnimationFrame(resolve));
           const begin = content.performance.now();
           doc.querySelector('.tb .seg [data-area="today"]').click();
           for (let tries = 0; tries < 600; tries++) {
             await frame();
             if (doc.querySelector('.hl .hrow')) break;
           }
           return content.performance.now() - begin;`,
          60_000,
        ),
      )
      if (run === 5) break
      await client.click('.tb .seg [data-area="plan"]')
      await client.waitForElements('.blk, .bar')
    }
    report.today = {
      medianMs: Math.round(median(readings)),
      maxMs: Math.round(Math.max(...readings)),
      rows: (await client.texts('.hl .hrow')).length,
    }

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
    report.findPaging = {
      medianMs: Math.round(median(readings)),
      maxMs: Math.round(Math.max(...readings)),
      busyBlocks: (await client.texts('.zg .busy')).length,
    }

    expect(median(readings)).toBeLessThan(LIMITS_MS.findPaging)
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
})

// V185: Der Start von Thunderbird mit und ohne Add-in, je fünf Starts im Wechsel, beide mit einem
// Profil, das schon einmal gestartet ist. Gemessen wird mit Thunderbirds eigener Uhr ab dem Start
// des Prozesses. Die Zahlen landen in artifacts/thunderbird/tempo-start.json.
describe.skipIf(!process.env.TB_TEMPO)('Start von Thunderbird mit und ohne Add-in', () => {
  const STARTS = 5
  const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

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
