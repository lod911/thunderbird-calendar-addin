// Erfundene Einträge als iCalendar-Text für die Prüfungen.

/** Fügt die Bausteine (VEVENT, VTODO) zu einem Kalender zusammen; Zeilenenden nach RFC 5545 */
export function ics(...components: string[]): string {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Linus-Kalender//Tests//DE']
  for (const component of components) {
    lines.push(
      ...component
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean),
    )
  }
  lines.push('END:VCALENDAR')
  return `${lines.join('\r\n')}\r\n`
}

/** Wie `ics`, aber als Mitteilung zwischen Organisator und Eingeladenen (REQUEST, REPLY, CANCEL …) */
export const icsMessage = (method: string, ...components: string[]): string =>
  ics(...components).replace('VERSION:2.0\r\n', `VERSION:2.0\r\nMETHOD:${method}\r\n`)

const pad = (value: number) => String(value).padStart(2, '0')

/** Der Tag als `20270112`, in der Zeitzone des Rechners */
export function icsDay(ms: number): string {
  const day = new Date(ms)
  return `${day.getFullYear()}${pad(day.getMonth() + 1)}${pad(day.getDate())}`
}

/** Tag und Uhrzeit ohne Zeitzone als `20270112T093000` */
export function icsLocal(ms: number): string {
  const day = new Date(ms)
  return `${icsDay(ms)}T${pad(day.getHours())}${pad(day.getMinutes())}00`
}

export interface IcsEntry {
  uid: string
  title: string
  /** Mit Uhrzeit: Millisekunden; ganztägig: Mitternacht des ersten und des Tages danach */
  startMs?: number
  endMs?: number
  isAllDay?: boolean
  /** Weitere Zeilen, z. B. `RRULE:FREQ=DAILY;COUNT=3` */
  extra?: string[]
}

const times = (start: string, end: string, { startMs, endMs, isAllDay }: IcsEntry): string[] => {
  const stamp = (name: string, ms: number) =>
    isAllDay ? `${name};VALUE=DATE:${icsDay(ms)}` : `${name}:${icsLocal(ms)}`
  return [
    ...(startMs === undefined ? [] : [stamp(start, startMs)]),
    ...(endMs === undefined ? [] : [stamp(end, endMs)]),
  ]
}

export const icsEvent = (entry: IcsEntry): string =>
  [
    'BEGIN:VEVENT',
    `UID:${entry.uid}`,
    `SUMMARY:${entry.title}`,
    ...times('DTSTART', 'DTEND', entry),
    ...(entry.extra ?? []),
    'END:VEVENT',
  ].join('\n')

export const icsTask = (entry: IcsEntry): string =>
  [
    'BEGIN:VTODO',
    `UID:${entry.uid}`,
    `SUMMARY:${entry.title}`,
    ...times('DTSTART', 'DUE', entry),
    ...(entry.extra ?? []),
    'END:VTODO',
  ].join('\n')
