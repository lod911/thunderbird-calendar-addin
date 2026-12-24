// Texterkennung (V38, V138): findet Datum und Zeit im Text einer Mail. Lokal, mit festen Regeln;
// die Wörter stehen in languages.ts. Sie schlägt nur vor: Jeder Fund trägt seine Fundstelle, und
// was zitiert, vergangen oder ungefähr ist, steht zuunterst.
import type { ItemType } from '../calendar/types'
import type { Translate } from '../format/format'
import { startOfDay } from '../time/days'
import { addDays, startOfWeek } from '../time/week'
import { LANGUAGES, type Language } from './languages'
import { quotedAt } from './quoted'

export interface Find {
  /** Der Tag, Mitternacht */
  dayMs: number
  /** Minuten ab Mitternacht; `null`: Der Text nennt keine Uhrzeit, es gilt die Standardzeit */
  startMinute: number | null
  /** Nur bei «von … bis …» */
  endMinute: number | null
  /** Vom Sendedatum aus gerechnet: Wochentag, «morgen», «in 3 Tagen», Uhrzeit ohne Tag */
  isRelative: boolean
  /** Ein Wort wie «bis» oder «spätestens» steht davor */
  isDeadline: boolean
  /** Ungefähre Angabe wie «nächste Woche» */
  isVague: boolean
  isQuoted: boolean
  /** Liegt vor heute */
  isPast: boolean
  /** Steht zuunterst und gedämpft */
  isWeak: boolean
  /** Der Satz um die Fundstelle */
  quote: { before: string; match: string; after: string }
  /** Die Fundstelle im Text */
  index: number
  length: number
}

export interface DetectOptions {
  /** Wann die Mail gesendet wurde: Von da aus wird gerechnet */
  sentMs: number
  /** Jetzt: Was davor liegt, gilt als vergangen */
  nowMs: number
}

/** Längere Mails werden nur bis hierher durchsucht */
const MAX_LENGTH = 50_000
/** So weit nach und vor einem Datum darf seine Uhrzeit stehen (Zeichen) */
const TIME_AFTER = 40
const TIME_BEFORE = 32
const QUOTE_BEFORE = 80
const QUOTE_AFTER = 100

interface Span {
  index: number
  length: number
}
const endOf = (span: Span) => span.index + span.length
const overlaps = (a: Span, b: Span) => a.index < endOf(b) && b.index < endOf(a)

// ── Suchmuster aus den Wörtern aller Sprachen ───────────────────────────────────────────────

const escaped = (word: string) =>
  word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')
/** Längere Wörter zuerst, damit «sept» vor «sep» greift; ohne Wörter passt nichts */
const anyOf = (words: string[]) =>
  words.length > 0
    ? [...new Set(words)]
        .sort((a, b) => b.length - a.length)
        .map(escaped)
        .join('|')
    : '(?!)'
const table = <T>(pick: (language: Language) => Record<string, T>): Record<string, T> =>
  Object.assign({}, ...LANGUAGES.map(pick))
const words = (pick: (language: Language) => string[]) => anyOf(LANGUAGES.flatMap(pick))
const lookup = <T>(entries: Record<string, T>, word: string): T | undefined =>
  entries[word.toLowerCase().replace(/\s+/g, ' ')]

const MONTHS = table((language) => language.months)
const MONTHS_FIRST = table((language) => (language.hasMonthFirst ? language.months : {}))
const WEEKDAYS = table((language) => language.weekdays)
const RELATIVE_DAYS = table((language) => language.relativeDays)
const NUMBERS = table((language) => language.numbers)

/** Anfang und Ende eines Worts; `\b` kennt keine Umlaute */
const B = String.raw`(?<![\p{L}\d])`
const E = String.raw`(?![\p{L}\d])`
const WEEKDAY = anyOf(Object.keys(WEEKDAYS))
const WEEKDAY_PREFIX = `(?:(?:${anyOf([
  ...Object.keys(WEEKDAYS),
  ...LANGUAGES.flatMap((language) => language.weekdaysShort),
])})[.,]?\\s+)`
const ORDINAL = words((language) => language.ordinals)
const CLOCK = words((language) => language.clockWords)
const AM_PM = String.raw`([ap])\.?\s?m\.?(?![\p{L}])`
const pattern = (source: string) => new RegExp(source, 'giu')

const DAY_MONTH = pattern(
  `${B}${WEEKDAY_PREFIX}?(\\d{1,2})(?:\\.|${ORDINAL})?\\s*(?:(?:${words((language) => language.monthLinks)})\\s+)?(${anyOf(Object.keys(MONTHS))})\\.?(?![\\p{L}])(?:,?\\s*(\\d{4})${E})?`,
)
const MONTH_DAY = pattern(
  `${B}${WEEKDAY_PREFIX}?(${anyOf(Object.keys(MONTHS_FIRST))})\\.?\\s+(\\d{1,2})(?:${ORDINAL})?${E}(?!\\s*(?:${CLOCK}|[ap]\\.?\\s?m)${E}|[:.]\\d)(?:,?\\s+(\\d{4})${E})?`,
)
/** «19.1.2027», «19.1.27», «19.1.» und, nur nach einem Wort wie «am», «19.01» */
const NUMERIC = pattern(
  `(?:${B}(${WEEKDAY_PREFIX})|(?<![\\p{L}\\d.,/:-]))(\\d{1,2})\\.(\\d{1,2})(?:\\.\\s?(\\d{4})(?!\\d)|\\.(\\d{2})(?![\\d.:])|(\\.)(?!\\d)|(?![\\d.:]|\\s*(?:${CLOCK})${E}))`,
)
const ISO = pattern(String.raw`(?<![\d-])(\d{4})-(\d{2})-(\d{2})(?![\d-])`)
const SLASHES = pattern(String.raw`(?<![\d/])(\d{1,2})/(\d{1,2})/(\d{4}|\d{2})(?![\d/])`)
const RELATIVE = pattern(`${B}(${anyOf(Object.keys(RELATIVE_DAYS))})${E}`)
const WEEKDAY_ALONE = pattern(
  `${B}(?:(${words((language) => language.weekAfterNext)})\\s+)?(${WEEKDAY})${E}`,
)
const IN_SOME = pattern(
  `${B}(?:${words((language) => language.inWords)})\\s+(\\d{1,2}|${anyOf(Object.keys(NUMBERS))})\\s+(?:(${words((language) => language.dayUnits)})|(${words((language) => language.weekUnits)}))${E}`,
)
const NEXT_WEEK = pattern(`${B}(?:${words((language) => language.nextWeek)})${E}`)

const TIME_WORD = `(?:${B}(${words((language) => language.timeWords)})\\s*)?`
const NUMBER = String.raw`(?<![\p{L}\d:.,/-])(\d{1,2})(?:([:.])(\d{2}))?`
const MARKER = `(?:\\s*(?:(${CLOCK})${E}|${AM_PM}))?`
const SINGLE_TIME = pattern(`${TIME_WORD}${NUMBER}(?![\\d:])${MARKER}`)
const TIME_RANGE = pattern(
  `${TIME_WORD}${NUMBER}\\s*(?:(?:${CLOCK})${E}\\s*)?(?:[-–—]|${B}(?:${words((language) => language.rangeWords)})${E})\\s*(\\d{1,2})(?:([:.])(\\d{2}))?(?![\\d:])${MARKER}`,
)
const MINUTES_AFTER_CLOCK = /^\s*(\d{2})(?!\d|[.:]\d|\s*\p{L})/u
const HOUR_WORDS = new Set(LANGUAGES.flatMap((language) => language.hourWords))

const DEADLINE = new RegExp(
  `(?:^|[^\\p{L}])(?:${words((language) => language.deadlineWords)})\\s+(?:(?:${words((language) => language.leadIns)})\\s+){0,2}$`,
  'iu',
)
const DATE_WORD = new RegExp(
  `(?:^|[^\\p{L}])(?:${words((language) => language.dateWords)})\\s+$`,
  'iu',
)
const DAYPART_WORDS = new Set(LANGUAGES.flatMap((language) => language.dayparts.words))
const DAYPART_AFTER = new RegExp(
  `(?:^|[^\\p{L}])(?:${anyOf([
    ...LANGUAGES.flatMap((language) => language.dayparts.after),
    ...Object.keys(WEEKDAYS),
  ])})\\s+$`,
  'iu',
)
const ABBREVIATION = new RegExp(
  `(?:^|[^\\p{L}])(?:${words((language) => language.abbreviations)})$`,
  'iu',
)

// ── Daten ───────────────────────────────────────────────────────────────────────────────────

interface DateMatch extends Span {
  dayMs: number
  isRelative: boolean
  isVague: boolean
  /**
   * Kurze Schreibweisen könnten auch eine Nummer sein. `word`: braucht ein Wort wie «am» davor.
   * `hint`: ein solches Wort, einen Doppelpunkt, einen Wochentag oder eine Uhrzeit daneben.
   */
  needs: 'word' | 'hint' | null
  /** Der Punkt am Schluss gehört zum Datum und kann zugleich den Satz beenden */
  endsWithDot: boolean
}

function dayOf(year: number, month: number, date: number): number | null {
  const day = new Date(year, month - 1, date)
  const isReal =
    day.getFullYear() === year && day.getMonth() === month - 1 && day.getDate() === date
  return isReal ? day.getTime() : null
}

interface Reference {
  sentDay: number
  isQuoted(index: number): boolean
}

/**
 * Ohne Jahr: das nächste solche Datum ab dem Sendetag (V138). Im Zitat das Datum, das dem
 * Sendetag am nächsten liegt, denn die zitierte Mail ist älter.
 */
function dayWithoutYear(month: number, date: number, index: number, from: Reference) {
  const year = new Date(from.sentDay).getFullYear()
  const days = [year - 1, year, year + 1, year + 2, year + 3, year + 4]
    .map((candidate) => dayOf(candidate, month, date))
    .filter((day) => day !== null)
  if (from.isQuoted(index)) {
    const distance = (day: number) => Math.abs(day - from.sentDay)
    return days.reduce<number | null>(
      (best, day) => (best === null || distance(day) < distance(best) ? day : best),
      null,
    )
  }
  return days.find((day) => day >= from.sentDay) ?? null
}

/** Zweistellig heisst 20xx; was weit weg liegt, ist kein Jahr, sondern eine andere Zahl */
function fullYear(text: string): number | null {
  const year = text.length === 2 ? 2000 + Number(text) : Number(text)
  return year >= 1990 && year <= 2100 ? year : null
}

const dayInYear = (year: string, month: number, date: number) => {
  const full = fullYear(year)
  return full === null ? null : dayOf(full, month, date)
}

function dateMatches(text: string, from: Reference): DateMatch[] {
  const found: DateMatch[] = []
  const add = (
    match: RegExpExecArray,
    dayMs: number | null,
    more: Partial<Pick<DateMatch, 'isRelative' | 'isVague' | 'needs' | 'endsWithDot'>> = {},
  ) => {
    if (dayMs === null) return
    found.push({
      index: match.index,
      length: match[0].length,
      dayMs,
      isRelative: false,
      isVague: false,
      needs: null,
      endsWithDot: false,
      ...more,
    })
  }
  const dated = (match: RegExpExecArray, year: string | undefined, month: number, date: number) =>
    year ? dayInYear(year, month, date) : dayWithoutYear(month, date, match.index, from)

  for (const match of text.matchAll(DAY_MONTH)) {
    const [, date = '', month = '', year] = match
    add(match, dated(match, year, lookup(MONTHS, month) ?? 0, Number(date)))
  }
  for (const match of text.matchAll(MONTH_DAY)) {
    const [, month = '', date = '', year] = match
    add(match, dated(match, year, lookup(MONTHS_FIRST, month) ?? 0, Number(date)))
  }
  for (const match of text.matchAll(NUMERIC)) {
    const [, weekday, date = '', month = '', longYear, shortYear, dot] = match
    const year = longYear ?? shortYear
    const needs = year || weekday ? null : dot ? 'hint' : 'word'
    add(match, dated(match, year, Number(month), Number(date)), {
      needs,
      endsWithDot: Boolean(dot),
    })
  }
  for (const match of text.matchAll(ISO)) {
    const [, year = '', month = '', date = ''] = match
    add(match, dayOf(Number(year), Number(month), Number(date)))
  }
  for (const match of text.matchAll(SLASHES)) {
    const [, first = '', second = '', year = ''] = match
    const [a, b] = [Number(first), Number(second)]
    // Tag/Monat oder Monat/Tag: nur, wenn es sich eindeutig lesen lässt
    const [date, month] = a > 12 || a === b ? [a, b] : b > 12 ? [b, a] : [0, 0]
    add(match, dayInYear(year, month, date))
  }
  for (const match of text.matchAll(RELATIVE)) {
    const [, word = ''] = match
    if (isDaypart(text, match.index, word)) continue
    add(match, addDays(from.sentDay, lookup(RELATIVE_DAYS, word) ?? 0), { isRelative: true })
  }
  for (const match of text.matchAll(WEEKDAY_ALONE)) {
    const [, afterNext, weekday = ''] = match
    const target = lookup(WEEKDAYS, weekday) ?? 0
    // Der nächste solche Tag nach dem Sendetag (V138)
    const ahead = (target - new Date(from.sentDay).getDay() + 7) % 7 || 7
    add(match, addDays(from.sentDay, ahead + (afterNext ? 7 : 0)), { isRelative: true })
  }
  for (const match of text.matchAll(IN_SOME)) {
    const [, count = '', days] = match
    const number = /^\d/.test(count) ? Number(count) : (lookup(NUMBERS, count) ?? 0)
    add(match, addDays(from.sentDay, number * (days ? 1 : 7)), { isRelative: true })
  }
  for (const match of text.matchAll(NEXT_WEEK)) {
    add(match, addDays(startOfWeek(from.sentDay), 7), { isRelative: true, isVague: true })
  }
  return withoutOverlaps(found)
}

/** «Guten Morgen», «am Freitag Morgen» und ein grosses «Morgen» mitten im Satz sind die Tageszeit */
function isDaypart(text: string, index: number, word: string): boolean {
  if (!DAYPART_WORDS.has(word.toLowerCase())) return false
  const line = text.slice(text.lastIndexOf('\n', index - 1) + 1, index)
  if (DAYPART_AFTER.test(line)) return true
  const isCapital = word[0] !== word[0]?.toLowerCase()
  return isCapital && !/(?:^|[.!?:])\s*$/.test(line)
}

/** Von Treffern, die sich überschneiden, bleibt der frühere, bei gleichem Anfang der längere */
function withoutOverlaps<T extends Span>(spans: T[]): T[] {
  const sorted = [...spans].sort((a, b) => a.index - b.index || b.length - a.length)
  const kept: T[] = []
  for (const span of sorted) {
    const last = kept.at(-1)
    if (!last || !overlaps(last, span)) kept.push(span)
  }
  return kept
}

// ── Uhrzeiten ───────────────────────────────────────────────────────────────────────────────

interface TimeMatch extends Span {
  startMinute: number
  endMinute: number | null
  /** Sicher eine Uhrzeit, auch ohne Datum daneben: «15 Uhr», «4 pm», «um 14:30» */
  isCertain: boolean
}

interface Clock {
  hour: string
  separator: string | undefined
  minute: string | undefined
}

function minutesOf({ hour, minute }: Clock, half: string | undefined): number | null {
  const [hours, minutes] = [Number(hour), Number(minute ?? 0)]
  if (minutes > 59 || hours > 23) return null
  // «um 15 am Dienstag»: Über zwölf ist «am» kein Vormittag, sondern ein deutsches Wort
  if (!half || hours > 12) return hours * 60 + minutes
  if (hours < 1) return null
  return ((hours % 12) + (half.toLowerCase() === 'p' ? 12 : 0)) * 60 + minutes
}

function singleTimes(segment: string, offset: number): TimeMatch[] {
  const found: TimeMatch[] = []
  for (const match of segment.matchAll(SINGLE_TIME)) {
    const [whole, word, hour = '', separator, minute, clock, half] = match
    let [length, minutes] = [whole.length, minute]
    if (clock && !minute) {
      // «14 Uhr 30»
      const after = MINUTES_AFTER_CLOCK.exec(segment.slice(match.index + whole.length))
      if (after?.[1] && Number(after[1]) < 60) {
        minutes = after[1]
        length += after[0].length
      }
    }
    const hasMarker = Boolean(clock || half)
    const afterHourWord = word !== undefined && HOUR_WORDS.has(word.toLowerCase())
    // «10.30» allein ist keine Uhrzeit, «um 9» neben einem Datum schon
    const isTime = hasMarker || afterHourWord || separator === ':'
    const startMinute = minutesOf({ hour, separator, minute: minutes }, half)
    if (!isTime || startMinute === null) continue
    found.push({
      index: offset + match.index,
      length,
      startMinute,
      endMinute: null,
      isCertain: hasMarker || (word !== undefined && separator === ':'),
    })
  }
  return found
}

function timeRanges(segment: string, offset: number): TimeMatch[] {
  const found: TimeMatch[] = []
  for (const match of segment.matchAll(TIME_RANGE)) {
    const [whole, , hour = '', separator, minute, endHour = '', endSeparator, endMinutes] = match
    const [clock, half] = [match[8], match[9]]
    const hasMarker = Boolean(clock || half)
    if (!hasMarker && separator !== ':' && endSeparator !== ':') continue
    let startMinute = minutesOf({ hour, separator, minute }, half)
    const endMinute = minutesOf(
      { hour: endHour, separator: endSeparator, minute: endMinutes },
      half,
    )
    if (startMinute === null || endMinute === null) continue
    // «from 11 to 1 pm»: Der Anfang liegt am Vormittag
    if (half && startMinute >= endMinute) startMinute -= 12 * 60
    if (startMinute < 0 || startMinute >= endMinute) continue
    found.push({
      index: offset + match.index,
      length: whole.length,
      startMinute,
      endMinute,
      isCertain: hasMarker,
    })
  }
  return found
}

/** Alle Uhrzeiten im Text; wo eine Spanne steht, zählt sie statt ihrer beiden Enden */
function timeMatches(text: string, from = 0, to = text.length): TimeMatch[] {
  const segment = text.slice(from, to)
  const ranges = timeRanges(segment, from)
  const singles = singleTimes(segment, from).filter(
    (single) => !ranges.some((range) => overlaps(range, single)),
  )
  return [...ranges, ...singles].sort((a, b) => a.index - b.index)
}

// ── Sätze ───────────────────────────────────────────────────────────────────────────────────

interface Sentence {
  start: number
  end: number
}

const SENTENCE_END = /([.!?:]+)(?=\s+["«„(]?\p{Lu})|\n+/gu

/** Wo Sätze enden. Ein Punkt in «19. Januar» oder nach «Nr.» beendet keinen. */
function sentenceCuts(text: string, dates: DateMatch[]): Sentence[] {
  const cuts: Sentence[] = []
  for (const match of text.matchAll(SENTENCE_END)) {
    const marks = match[1]
    if (!marks) {
      cuts.push({ start: match.index, end: match.index + match[0].length })
      continue
    }
    const at = match.index
    const date = dates.find((candidate) => at >= candidate.index && at < endOf(candidate))
    if (date && !(date.endsWithDot && at === endOf(date) - 1)) continue
    if (!date && marks.startsWith('.')) {
      const before = text.slice(Math.max(0, at - 12), at)
      if (/\d$/.test(before) || ABBREVIATION.test(before)) continue
    }
    cuts.push({ start: at + marks.length, end: at + marks.length })
  }
  return cuts
}

/** Der Satz um eine Stelle: vom Ende des letzten Schnitts davor bis zum Anfang des nächsten */
function sentenceAround(text: string, cuts: Sentence[], span: Span): Sentence {
  let [start, end] = [0, text.length]
  for (const cut of cuts) {
    if (cut.end <= span.index) start = cut.end
    else if (cut.start >= endOf(span)) {
      end = cut.start
      break
    }
  }
  return { start, end }
}

const squashed = (text: string) => text.replace(/\s+/g, ' ')

function quoteOf(text: string, sentence: Sentence, span: Span): Find['quote'] {
  let before = squashed(text.slice(sentence.start, span.index)).trimStart()
  let after = squashed(text.slice(endOf(span), sentence.end)).trimEnd()
  if (before.length > QUOTE_BEFORE) {
    const cut = before.slice(-QUOTE_BEFORE)
    before = `… ${cut.slice(cut.indexOf(' ') + 1)}`
  }
  if (after.length > QUOTE_AFTER) {
    const cut = after.slice(0, QUOTE_AFTER)
    after = `${cut.slice(0, cut.lastIndexOf(' '))} …`
  }
  return { before, match: squashed(text.slice(span.index, endOf(span))), after }
}

// ── Zusammensetzen ──────────────────────────────────────────────────────────────────────────

/** Rückt eine Fenstergrenze, die mitten in ein Wort fiel, an dessen Ende: Keine Zahl wird zerschnitten */
function pastWord(text: string, at: number, limit: number): number {
  let edge = at
  while (edge < limit && /\S/.test(text[edge - 1] ?? ' ') && /\S/.test(text[edge] ?? ' ')) edge += 1
  return edge
}

interface Raw extends Omit<Find, 'isWeak' | 'quote'> {
  sentence: Sentence
}

export function detectDates(source: string, { sentMs, nowMs }: DetectOptions): Find[] {
  const text = source.slice(0, MAX_LENGTH)
  const isQuoted = quotedAt(text)
  const sentDay = startOfDay(sentMs)
  const today = startOfDay(nowMs)
  const dates = dateMatches(text, { sentDay, isQuoted })
  const cuts = sentenceCuts(text, dates)
  const times = timeMatches(text).filter((time) => !dates.some((date) => overlaps(date, time)))
  const used = new Set<TimeMatch>()
  const raws: Raw[] = []

  for (const [number, date] of dates.entries()) {
    const quoted = isQuoted(date.index)
    const sentence = sentenceAround(text, cuts, date)
    const [previous, next] = [dates[number - 1], dates[number + 1]]
    // Erst die Uhrzeit danach, sonst jene davor; jede gehört nur zu einem Datum
    const afterLimit = Math.min(sentence.end, next?.index ?? text.length)
    const afterEnd = pastWord(text, Math.min(afterLimit, endOf(date) + TIME_AFTER), afterLimit)
    const beforeLimit = Math.max(sentence.start, previous ? endOf(previous) : 0)
    const beforeStart =
      beforeLimit >= date.index - TIME_BEFORE
        ? beforeLimit
        : pastWord(text, date.index - TIME_BEFORE, date.index)
    const isFree = (candidate: TimeMatch) => !used.has(candidate)
    const time = date.isVague
      ? undefined
      : (times.find(
          (candidate) =>
            isFree(candidate) && candidate.index >= endOf(date) && endOf(candidate) <= afterEnd,
        ) ??
        times.findLast(
          (candidate) =>
            isFree(candidate) && candidate.index >= beforeStart && endOf(candidate) <= date.index,
        ))
    const line = text.slice(text.lastIndexOf('\n', date.index - 1) + 1, date.index)
    const hasWord = DATE_WORD.test(line)
    if (date.needs === 'word' && !hasWord) continue
    if (date.needs === 'hint' && !hasWord && !time && !/:\s*$/.test(line)) continue
    // Im Zitat zählt nur, was nicht vom Sendedatum abhängt
    if (quoted && date.isRelative) continue
    if (time) used.add(time)

    const index = Math.min(date.index, time?.index ?? date.index)
    const end = Math.max(endOf(date), time ? endOf(time) : 0)
    raws.push({
      dayMs: date.dayMs,
      startMinute: time?.startMinute ?? null,
      endMinute: time?.endMinute ?? null,
      isRelative: date.isRelative,
      isDeadline: DEADLINE.test(text.slice(sentence.start, date.index)),
      isVague: date.isVague,
      isQuoted: quoted,
      isPast: date.dayMs < today,
      index,
      length: end - index,
      sentence,
    })
  }

  // Eine Uhrzeit ohne eigenes Datum gehört zum Tag, der im selben Satz davor steht («am 19.1. um
  // 10 oder um 14 Uhr»); sonst gilt sie für den Sendetag (V138)
  const dated = [...raws]
  for (const time of times) {
    if (used.has(time) || !time.isCertain || isQuoted(time.index)) continue
    const sentence = sentenceAround(text, cuts, time)
    const day = dated.findLast(
      (find) => find.sentence.start === sentence.start && find.index < time.index && !find.isVague,
    )
    raws.push({
      dayMs: day?.dayMs ?? sentDay,
      startMinute: time.startMinute,
      endMinute: time.endMinute,
      isRelative: day?.isRelative ?? true,
      isDeadline: false,
      isVague: false,
      isQuoted: false,
      isPast: (day?.dayMs ?? sentDay) < today,
      index: time.index,
      length: time.length,
      sentence,
    })
  }

  return ranked(raws).map(({ sentence, ...find }) => ({
    ...find,
    quote: quoteOf(text, sentence, find),
  }))
}

const isDimmed = (find: Raw) => find.isQuoted || find.isPast || find.isVague
const isStrong = (find: Raw) => find.isDeadline || find.startMinute !== null

/** Gute Funde in der Reihenfolge des Texts; darunter das Gedämpfte, Vergangenes zuletzt */
function ranked(raws: Raw[]): (Raw & { isWeak: boolean })[] {
  const hasStrong = raws.some((find) => !isDimmed(find) && isStrong(find))
  const rank = (find: Raw & { isWeak: boolean }) => (find.isWeak ? (find.isPast ? 2 : 1) : 0)
  const sorted = raws
    // Neben einem Fund mit Frist oder Zeit ist ein blosses Datum nur «weiteres Datum im Text»
    .map((find) => ({ ...find, isWeak: isDimmed(find) || (hasStrong && !isStrong(find)) }))
    .sort((a, b) => rank(a) - rank(b) || a.index - b.index)
  const seen = new Set<string>()
  return sorted.filter((find) => {
    const key = `${find.dayMs}/${find.startMinute}/${find.endMinute}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/** Der Fund, der vorgeschlagen wird: für eine Aufgabe die Frist, für einen Termin jener mit Zeit */
export function bestFind(finds: Find[], type: ItemType): Find | null {
  const good = finds.filter((find) => !find.isWeak)
  const fits = (find: Find) => (type === 'task' ? find.isDeadline : find.startMinute !== null)
  return good.find(fits) ?? good[0] ?? null
}

/** Warum der Fund vorgeschlagen wird, als Satz für die Oberfläche */
export function findReason(find: Find, t: Translate): string {
  if (find.isPast && find.isQuoted) return t('findReasonPastQuoted')
  if (find.isQuoted) return t('findReasonQuoted')
  if (find.isPast) return t('findReasonPast')
  if (find.isVague) return t('findReasonVague')
  if (find.isDeadline)
    return t(find.isRelative ? 'findReasonDeadlineRelative' : 'findReasonDeadline')
  if (find.startMinute !== null) {
    return t(find.isRelative ? 'findReasonTimeRelative' : 'findReasonComplete')
  }
  if (find.isWeak) return t('findReasonOther')
  return t(find.isRelative ? 'findReasonRelative' : 'findReasonDate')
}
