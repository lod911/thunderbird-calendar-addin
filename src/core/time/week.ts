/** Montag um Mitternacht (Ortszeit) der Woche, in der der Zeitpunkt liegt */
export function startOfWeek(ms: number): number {
  const day = new Date(ms)
  day.setHours(0, 0, 0, 0)
  day.setDate(day.getDate() - ((day.getDay() + 6) % 7))
  return day.getTime()
}

/** Dieselbe Uhrzeit einige Kalendertage später; ein Tag hat bei der Zeitumstellung nicht 24 Stunden */
export function addDays(ms: number, days: number): number {
  const day = new Date(ms)
  day.setDate(day.getDate() + days)
  return day.getTime()
}
