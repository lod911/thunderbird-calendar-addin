// Erzeuger der Testmenge für die Tempo-Messung: 10 Kalender, 20'000 Einträge, davon 200 Serien
// und 500 offene Aufgaben. Alles erfunden und bei jedem Lauf gleich.
import { ics } from './ics'

export interface TestCalendar {
  name: string
  color: string
  /** Alle Einträge: einzelne Termine, Serien und Aufgaben */
  entries: number
  series: number
  tasks: number
  ics: string
}

/**
 * Grösse und Serien sind absichtlich ungleich verteilt, damit die Messung zeigt, was das Lesen
 * bremst: grosse Kalender ohne Serien, kleine mit vielen.
 */
const PLAN = [
  { name: 'Archiv', events: 6000, series: 0, tasks: 0 },
  { name: 'Büro', events: 5000, series: 20, tasks: 200 },
  { name: 'Projekte', events: 3000, series: 0, tasks: 0 },
  { name: 'Familie', events: 2000, series: 60, tasks: 200 },
  { name: 'Verein', events: 1200, series: 0, tasks: 0 },
  { name: 'Ferien', events: 800, series: 0, tasks: 0 },
  { name: 'Kurse', events: 600, series: 0, tasks: 0 },
  { name: 'Haushalt', events: 400, series: 20, tasks: 100 },
  { name: 'Wiederkehrendes', events: 200, series: 100, tasks: 0 },
  { name: 'Feiertage', events: 100, series: 0, tasks: 0 },
] as const

const COLORS = ['#1f6feb', '#8250df', '#1a7f37', '#cf222e', '#bf8700'] as const
const TITLES = ['Sitzung', 'Besprechung', 'Telefon', 'Abgabe', 'Training', 'Besuch'] as const
const RULES = [
  'FREQ=WEEKLY',
  'FREQ=WEEKLY',
  'FREQ=WEEKLY',
  'FREQ=WEEKLY;INTERVAL=2',
  'FREQ=DAILY;BYDAY=MO,TU,WE,TH,FR',
  'FREQ=MONTHLY',
  'FREQ=MONTHLY',
  'FREQ=YEARLY',
  'FREQ=WEEKLY;COUNT=40',
  'FREQ=DAILY;COUNT=30',
] as const

const FIRST_DAY = Date.UTC(2024, 0, 1)
const DAYS = 5 * 365 + 2
const DAY_MS = 86_400_000

/** Kleiner Zufallsgenerator mit festem Startwert (mulberry32) */
function random(seed: number): () => number {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let value = Math.imul(state ^ (state >>> 15), 1 | state)
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296
  }
}

const pad = (value: number) => String(value).padStart(2, '0')
const dateOf = (day: number) => {
  const date = new Date(FIRST_DAY + day * DAY_MS)
  return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}`
}
const timeOf = (minutes: number) => `${pad(Math.floor(minutes / 60))}${pad(minutes % 60)}00`

export function createTestSet(seed = 20_261_224): TestCalendar[] {
  const next = random(seed)
  const pick = <T>(values: readonly T[]) => values[Math.floor(next() * values.length)] as T
  const below = (limit: number) => Math.floor(next() * limit)
  /** Uhrzeit zwischen 07:00 und 19:00 im Viertelstundenraster, Dauer 15 bis 120 Minuten */
  const timed = (day: number) => {
    const start = 7 * 60 + below(48) * 15
    const end = start + (1 + below(8)) * 15
    return `DTSTART;TZID=Europe/Zurich:${dateOf(day)}T${timeOf(start)}
            DTEND;TZID=Europe/Zurich:${dateOf(day)}T${timeOf(end)}`
  }

  return PLAN.map((plan, index) => {
    const prefix = `k${index + 1}`
    const components: string[] = []
    for (let n = 0; n < plan.events; n++) {
      const day = below(DAYS)
      // Jeder zehnte Termin ist ganztägig, einige davon mehrtägig
      const when =
        n % 10 === 0
          ? `DTSTART;VALUE=DATE:${dateOf(day)}
             DTEND;VALUE=DATE:${dateOf(day + 1 + (n % 30 === 0 ? below(4) : 0))}`
          : timed(day)
      components.push(`BEGIN:VEVENT
        UID:${prefix}-termin-${n}
        SUMMARY:${pick(TITLES)} ${n}
        ${when}
        END:VEVENT`)
    }
    for (let n = 0; n < plan.series; n++) {
      // Serien beginnen in den ersten drei Jahren und laufen teils ohne Ende
      components.push(`BEGIN:VEVENT
        UID:${prefix}-serie-${n}
        SUMMARY:Serie ${n}
        ${timed(below(3 * 365))}
        RRULE:${RULES[n % RULES.length]}
        END:VEVENT`)
    }
    for (let n = 0; n < plan.tasks; n++) {
      // Jede zweite Aufgabe ist ungeplant
      const due = n % 2 === 0 ? '' : `DUE;VALUE=DATE:${dateOf(3 * 365 + below(2 * 365))}`
      components.push(`BEGIN:VTODO
        UID:${prefix}-aufgabe-${n}
        SUMMARY:Aufgabe ${n}
        ${due}
        END:VTODO`)
    }
    return {
      name: plan.name,
      color: COLORS[index % COLORS.length] as string,
      entries: plan.events + plan.series + plan.tasks,
      series: plan.series,
      tasks: plan.tasks,
      ics: ics(...components),
    }
  })
}
