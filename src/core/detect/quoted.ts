// Welche Stellen eines Mailtexts zitiert sind: Zeilen mit «>» und alles ab dem Kopf einer
// zitierten Mail («Am … schrieb …:», «Von: … Gesendet: …»).
import { LANGUAGES } from './languages'

const HEADERS = LANGUAGES.flatMap((language) => language.quoteHeaders)
const field = (words: string[]) => new RegExp(`^(?:${words.join('|')}):\\s*\\S`, 'iu')
const FROM = field(LANGUAGES.flatMap((language) => language.quoteFrom))
const SENT = field(LANGUAGES.flatMap((language) => language.quoteSent))
/** So viele Zeilen nach «Von:» darf «Gesendet:» stehen */
const HEADER_LINES = 4

/** @returns Eine Funktion, die für eine Stelle im Text sagt, ob sie zitiert ist */
export function quotedAt(text: string): (index: number) => boolean {
  const lines = text.split('\n')
  const marked: [number, number][] = []
  let rest = Number.POSITIVE_INFINITY
  let offset = 0
  for (const [number, line] of lines.entries()) {
    const trimmed = line.trim()
    if (trimmed.startsWith('>')) marked.push([offset, offset + line.length])
    else if (
      HEADERS.some((header) => header.test(trimmed)) ||
      (FROM.test(trimmed) &&
        lines.slice(number + 1, number + 1 + HEADER_LINES).some((next) => SENT.test(next.trim())))
    ) {
      rest = offset
      break
    }
    offset += line.length + 1
  }
  return (index) => index >= rest || marked.some(([start, end]) => index >= start && index <= end)
}
