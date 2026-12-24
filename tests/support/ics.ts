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
