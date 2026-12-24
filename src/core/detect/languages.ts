// Die Wörter, an denen die Texterkennung Datum und Zeit erkennt (V38). Eine weitere Sprache ist
// eine weitere Tabelle in LANGUAGES; die Erkennung selbst (detect.ts) kennt keine Wörter.
// Alles klein geschrieben; Gross- und Kleinschreibung spielt beim Suchen keine Rolle.

export interface Language {
  /** Monatsnamen und ihre Kürzel (ohne Punkt), 1 bis 12 */
  months: Record<string, number>
  /** Der Monat steht vor dem Tag: «January 19» */
  hasMonthFirst: boolean
  /** Wochentage ausgeschrieben, 0 = Sonntag */
  weekdays: Record<string, number>
  /** Kürzel der Wochentage; sie zählen nur direkt vor einem Datum («Mi, 20.1.») */
  weekdaysShort: string[]
  /** Wörter für einen Tag, gezählt ab dem Sendedatum */
  relativeDays: Record<string, number>
  /** Wörter aus `relativeDays`, die auch eine Tageszeit heissen, und wonach sie das tun */
  dayparts: { words: string[]; after: string[] }
  /** «in drei Tagen», «in two weeks» */
  inWords: string[]
  numbers: Record<string, number>
  dayUnits: string[]
  weekUnits: string[]
  /** Ungefähr: der Montag der nächsten Woche */
  nextWeek: string[]
  /** Vor einem Wochentag: eine Woche später als der nächste */
  weekAfterNext: string[]
  /** Zeigen eine Frist an, wenn sie vor dem Datum stehen */
  deadlineWords: string[]
  /** Kleine Wörter, die zwischen Frist-Wort und Datum stehen dürfen */
  leadIns: string[]
  /** Nach diesen Wörtern ist «19.1.» ein Datum und keine Nummer */
  dateWords: string[]
  /** Zwischen Tag und Monat: «3rd of March» */
  monthLinks: string[]
  /** Endungen der Ordnungszahl: «19th» */
  ordinals: string[]
  /** Nach diesen Wörtern ist eine blosse Zahl eine Uhrzeit: «um 10» */
  hourWords: string[]
  /** Dürfen vor einer Uhrzeit stehen und gehören zur Fundstelle */
  timeWords: string[]
  /** Nach der Zahl: «10 Uhr», «8h» */
  clockWords: string[]
  /** Zwischen zwei Uhrzeiten */
  rangeWords: string[]
  /** Eine Zeile, ab der der Rest zitiert ist */
  quoteHeaders: RegExp[]
  /** Kopfzeilen einer zitierten Mail: erst der Absender, kurz danach das Datum */
  quoteFrom: string[]
  quoteSent: string[]
  /** Kürzel mit Punkt, nach denen der Satz weitergeht */
  abbreviations: string[]
}

export const GERMAN: Language = {
  months: {
    januar: 1,
    jänner: 1,
    jan: 1,
    februar: 2,
    feb: 2,
    märz: 3,
    maerz: 3,
    mär: 3,
    mrz: 3,
    april: 4,
    apr: 4,
    mai: 5,
    juni: 6,
    jun: 6,
    juli: 7,
    jul: 7,
    august: 8,
    aug: 8,
    september: 9,
    sept: 9,
    sep: 9,
    oktober: 10,
    okt: 10,
    november: 11,
    nov: 11,
    dezember: 12,
    dez: 12,
  },
  hasMonthFirst: false,
  weekdays: {
    sonntag: 0,
    montag: 1,
    dienstag: 2,
    mittwoch: 3,
    donnerstag: 4,
    freitag: 5,
    samstag: 6,
    sonnabend: 6,
  },
  weekdaysShort: ['so', 'mo', 'di', 'mi', 'do', 'fr', 'sa'],
  relativeDays: { heute: 0, morgen: 1, übermorgen: 2, uebermorgen: 2 },
  dayparts: {
    words: ['morgen'],
    after: [
      'guten',
      'am',
      'jeden',
      'heute',
      'gestern',
      'diesen',
      'vom',
      'den',
      'dem',
      'der',
      'einen',
      'schönen',
      'frühen',
    ],
  },
  inWords: ['in'],
  numbers: {
    ein: 1,
    einem: 1,
    einer: 1,
    zwei: 2,
    drei: 3,
    vier: 4,
    fünf: 5,
    sechs: 6,
    sieben: 7,
    acht: 8,
    neun: 9,
    zehn: 10,
    vierzehn: 14,
  },
  dayUnits: ['tag', 'tagen'],
  weekUnits: ['woche', 'wochen'],
  nextWeek: ['nächste woche', 'nächster woche', 'kommende woche', 'kommender woche'],
  weekAfterNext: ['übernächsten', 'übernächster', 'übernächste'],
  deadlineWords: ['bis', 'spätestens', 'bis spätestens', 'vor'],
  leadIns: ['am', 'zum', 'den', 'dem', 'nächsten', 'nächster', 'kommenden', 'diesen', 'ende'],
  dateWords: ['am', 'bis', 'ab', 'vom', 'zum', 'den', 'dem', 'der', 'seit', 'spätestens', 'vor'],
  monthLinks: [],
  ordinals: [],
  hourWords: ['um', 'gegen'],
  timeWords: ['um', 'gegen', 'ab', 'von'],
  clockWords: ['uhr', 'h'],
  rangeWords: ['bis'],
  quoteHeaders: [
    /^am\s.{3,80}\sschrieb\s.*$/iu,
    /^-{2,}\s*(?:ursprüngliche nachricht|weitergeleitete nachricht)\s*-{2,}/iu,
  ],
  quoteFrom: ['von'],
  quoteSent: ['gesendet', 'datum'],
  abbreviations: ['z', 'b', 'dr', 'nr', 'ca', 'bzw', 'tel', 'str', 'inkl', 'evtl', 'ggf', 'vgl'],
}

export const ENGLISH: Language = {
  months: {
    january: 1,
    jan: 1,
    february: 2,
    feb: 2,
    march: 3,
    mar: 3,
    april: 4,
    apr: 4,
    may: 5,
    june: 6,
    jun: 6,
    july: 7,
    jul: 7,
    august: 8,
    aug: 8,
    september: 9,
    sept: 9,
    sep: 9,
    october: 10,
    oct: 10,
    november: 11,
    nov: 11,
    december: 12,
    dec: 12,
  },
  hasMonthFirst: true,
  weekdays: {
    sunday: 0,
    monday: 1,
    tuesday: 2,
    wednesday: 3,
    thursday: 4,
    friday: 5,
    saturday: 6,
  },
  weekdaysShort: ['sun', 'mon', 'tue', 'tues', 'wed', 'thu', 'thur', 'thurs', 'fri', 'sat'],
  relativeDays: { today: 0, tomorrow: 1, 'day after tomorrow': 2 },
  dayparts: { words: [], after: [] },
  inWords: ['in'],
  numbers: {
    a: 1,
    one: 1,
    two: 2,
    three: 3,
    four: 4,
    five: 5,
    six: 6,
    seven: 7,
    eight: 8,
    nine: 9,
    ten: 10,
  },
  dayUnits: ['day', 'days'],
  weekUnits: ['week', 'weeks'],
  nextWeek: ['next week', 'the coming week'],
  weekAfterNext: [],
  deadlineWords: ['by', 'until', 'till', 'before', 'no later than', 'due', 'due on'],
  leadIns: ['on', 'the', 'next', 'this', 'coming', 'end of'],
  dateWords: ['on', 'by', 'until', 'till', 'before', 'since', 'from'],
  monthLinks: ['of'],
  ordinals: ['st', 'nd', 'rd', 'th'],
  hourWords: [],
  timeWords: ['at', 'from', '@'],
  clockWords: ["o'clock"],
  rangeWords: ['to', 'until'],
  quoteHeaders: [
    /^on\s.{3,80}\swrote\b.*$/iu,
    /^-{2,}\s*(?:original message|forwarded message)\s*-{2,}/iu,
  ],
  quoteFrom: ['from'],
  quoteSent: ['sent', 'date'],
  abbreviations: ['mr', 'mrs', 'ms', 'st', 'no', 'e', 'g', 'i', 'etc'],
}

export const LANGUAGES: readonly Language[] = [GERMAN, ENGLISH]
