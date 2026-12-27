// Die vorgeschlagenen Zeiten als Tabelle für eine Mail (V45, V154 bis V156).
import {
  formatDateLong,
  formatTime,
  monthName,
  type Translate,
  weekdayLong,
  weekdayShort,
} from '../format/format'
import type { FindTimeOutput } from '../settings/settings'
import type { Slot } from './slots'

export const TABLE_DATE_FORMATS = [
  'shortMonth',
  'longDay',
  'longNumeric',
  'shortNumeric',
  'numeric',
] as const
export type TableDateFormat = (typeof TABLE_DATE_FORMATS)[number]

export interface TableRow {
  date: string
  time: string
}

/** Was in die Mail kommt: als HTML und, für Mails in reinem Text, als Zeilen */
export interface MailTable {
  html: string
  text: string
}

/** Der Text einer Mail im Fenster zum Verfassen */
export interface ComposeBody {
  isPlainText: boolean
  body: string
  plainTextBody: string
}

const pad = (value: number) => String(value).padStart(2, '0')

function numericDate(ms: number): string {
  const date = new Date(ms)
  return `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()}`
}

/**
 * «Mo. 28. Dezember 2027», «Montag, 28. Dezember 2027», «Montag, 28.12.2027», «Mo. 28.12.2027»
 * oder «28.12.2027»
 */
export function tableDate(ms: number, format: TableDateFormat): string {
  const date = new Date(ms)
  switch (format) {
    case 'shortMonth':
      return formatDateLong(ms)
    case 'longDay':
      return `${weekdayLong(ms)}, ${date.getDate()}. ${monthName(ms)} ${date.getFullYear()}`
    case 'longNumeric':
      return `${weekdayLong(ms)}, ${numericDate(ms)}`
    case 'shortNumeric':
      return `${weekdayShort(ms)}. ${numericDate(ms)}`
    case 'numeric':
      return numericDate(ms)
  }
}

/** Die Auswahl der Einstellungen; die Beispiele zeigen den heutigen Tag */
export const tableDateChoices = (nowMs: number): { value: TableDateFormat; label: string }[] =>
  TABLE_DATE_FORMATS.map((value) => ({ value, label: tableDate(nowMs, value) }))

/** «10:00–11:00 Uhr», nur mit Startzeit «10:00 Uhr», nur mit Datum leer */
function rowTime({ startMs, endMs, shape }: Slot, t: Translate): string {
  if (shape === 'date') return ''
  return shape === 'start'
    ? t('findTableStart', formatTime(startMs))
    : t('findTableClock', formatTime(startMs), formatTime(endMs))
}

/** Je Vorschlag eine Zeile, nach Zeit sortiert */
export function tableRows(slots: Slot[], format: TableDateFormat, t: Translate): TableRow[] {
  return [...slots]
    .sort((a, b) => a.startMs - b.startMs)
    .map((slot) => ({ date: tableDate(slot.startMs, format), time: rowTime(slot, t) }))
}

/** Nennt kein Vorschlag eine Uhrzeit, hat die Tabelle nur die Spalte «Datum» */
export const hasTimes = (rows: TableRow[]): boolean => rows.some((row) => row.time !== '')

/** «Mo. 18. Januar 2027, 10:00–11:00 Uhr» */
export const rowLine = ({ date, time }: TableRow): string => (time ? `${date}, ${time}` : date)

export interface TableOptions {
  output?: FindTimeOutput
  /** Der Satz «Folgende Zeiten wären …» davor; beim Kopieren fehlt er */
  withIntro?: boolean
}

const escapeHtml = (text: string): string =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

// Rahmen und Abstände stehen an jeder Zelle: Ein Mailprogramm kennt die Klassen der Seite nicht
const CELL = 'border:1px solid #8c959f;padding:3px 9px;text-align:left'

/** Nur der Satz und die Tabelle oder Liste: keine Anrede, kein Gruss (V154) */
export function tableHtml(
  slots: Slot[],
  format: TableDateFormat,
  t: Translate,
  { output = 'table', withIntro = true }: TableOptions = {},
): string {
  const intro = withIntro ? `<p>${escapeHtml(t('findTableIntro'))}</p>` : ''
  const rows = tableRows(slots, format, t)
  if (output === 'list') {
    return `${intro}<ul>${rows.map((row) => `<li>${escapeHtml(rowLine(row))}</li>`).join('')}</ul>`
  }
  const withTimes = hasTimes(rows)
  const line = (tag: 'th' | 'td', { date, time }: TableRow) =>
    `<tr>${(withTimes ? [date, time] : [date])
      .map((text) => `<${tag} style="${CELL}">${escapeHtml(text)}</${tag}>`)
      .join('')}</tr>`
  const head = line('th', { date: t('findTableDate'), time: t('findTableTime') })
  const body = rows.map((row) => line('td', row)).join('')
  return `${intro}<table style="border-collapse:collapse">${head}${body}</table>`
}

/** Als reiner Text: je Vorschlag eine Zeile, als Liste mit «- » davor */
export function tableText(
  slots: Slot[],
  format: TableDateFormat,
  t: Translate,
  { output = 'table', withIntro = true }: TableOptions = {},
): string {
  const bullet = output === 'list' ? '- ' : ''
  const lines = tableRows(slots, format, t).map((row) => bullet + rowLine(row))
  return [...(withIntro ? [t('findTableIntro'), ''] : []), ...lines].join('\n')
}

const BODY_START = /<body\b[^>]*>/i

/**
 * Setzt die Tabelle an den Anfang des Textes einer Antwort; Zitat und Signatur bleiben stehen.
 * `null`: Der Anfang liess sich nicht finden, der Text bleibt, wie er ist.
 */
export function withTable(
  details: ComposeBody,
  table: MailTable,
): { body: string } | { plainTextBody: string } | null {
  if (details.isPlainText) {
    const rest = details.plainTextBody.replace(/^\n+/, '')
    return { plainTextBody: `${table.text}\n\n${rest}` }
  }
  const start = BODY_START.exec(details.body)
  if (!start) return null
  const at = start.index + start[0].length
  return { body: details.body.slice(0, at) + table.html + details.body.slice(at) }
}
