// Zeilen eines Kalendertexts (`.ics`) schreiben: Werte maskieren, Zeiten stempeln, umbrechen.

export const isControl = (code: number): boolean => code < 0x20 || code === 0x7f

/** Text als Wert einer Zeile: Was im Text stand, kann nie eine eigene Zeile beginnen */
export function escaped(text: string): string {
  let out = ''
  for (const char of text.replace(/\r\n?/g, '\n')) {
    if (char === '\n') out += '\\n'
    else if (char === '\\' || char === ';' || char === ',') out += `\\${char}`
    else if (isControl(char.codePointAt(0) ?? 0)) out += ' '
    else out += char
  }
  return out
}

const LINE_BYTES = 73

const byteLength = (code: number): number =>
  code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x1_0000 ? 3 : 4

/** Bricht eine Zeile um; die Fortsetzung beginnt mit einem Leerzeichen, kein Zeichen wird zerteilt */
export function folded(line: string): string[] {
  const lines: string[] = []
  let current = ''
  let used = 0
  for (const char of line) {
    const size = byteLength(char.codePointAt(0) ?? 0)
    if (used + size > LINE_BYTES) {
      lines.push(current)
      current = ' '
      used = 1
    }
    current += char
    used += size
  }
  lines.push(current)
  return lines
}

const two = (value: number): string => String(value).padStart(2, '0')

/** Zeitpunkt in Weltzeit, z. B. `20270114T070000Z` */
export const utcStamp = (ms: number): string => {
  const date = new Date(ms)
  return (
    `${date.getUTCFullYear()}${two(date.getUTCMonth() + 1)}${two(date.getUTCDate())}` +
    `T${two(date.getUTCHours())}${two(date.getUTCMinutes())}${two(date.getUTCSeconds())}Z`
  )
}

/** Tag in der Zeitzone des Users, z. B. `20270114` */
export const dayStamp = (date: Date): string =>
  `${date.getFullYear()}${two(date.getMonth() + 1)}${two(date.getDate())}`

/** Die Zeilen als Datei: umbrochen, mit den Zeilenenden des Formats */
export const icsText = (lines: string[]): string => `${lines.flatMap(folded).join('\r\n')}\r\n`
