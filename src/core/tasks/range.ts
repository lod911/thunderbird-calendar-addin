// «Fällig im Zeitraum» im Overlay wählen: Der erste Klick setzt den Anfang, der zweite das Ende.
// Tage sind Texte wie `2027-01-14`; so lassen sie sich ohne Umrechnen vergleichen.

export interface DayRange {
  /** Leer: offen */
  from: string
  to: string
}

export interface Picked {
  range: DayRange
  /** Anfang und Ende stehen: Das Overlay kann schliessen */
  isDone: boolean
}

/** Ein Klick auf einen Tag. Vor dem Anfang beginnt die Wahl neu, ebenso nach einem ganzen Zeitraum. */
export function pickDay(range: DayRange, day: string): Picked {
  const awaitsEnd = range.from !== '' && range.to === ''
  if (!awaitsEnd || day < range.from) return { range: { from: day, to: '' }, isDone: false }
  return { range: { from: range.from, to: day }, isDone: true }
}

export type DayMark = 'start' | 'end' | 'in' | 'single'

/**
 * Wie ein Tag im Overlay steht.
 * @param hover Der Tag unter dem Zeiger: Nach dem ersten Klick zeigt er das Ende als Vorschau
 */
export function dayMark(range: DayRange, hover: string | null, day: string): DayMark | null {
  const { from } = range
  const to = range.to || (from !== '' && hover !== null && hover >= from ? hover : from)
  if (from === '') {
    if (to === '') return null
    return day === to ? 'end' : day < to ? 'in' : null
  }
  if (day === from) return to === from ? 'single' : 'start'
  if (day === to) return 'end'
  return day > from && day < to ? 'in' : null
}
