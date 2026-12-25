// Fundstellen der unscharfen Suche im angezeigten Text (K9.6). Markiert wird nach denselben
// Regeln, nach denen `rankText` findet: zusammenhängend, Anfangsbuchstaben, lose Zeichenfolge.
import { fold, looseMatch, WORD_BREAK } from './fuzzy'

/** Ein Stück `[von, bis)` des Textes, wie er dasteht */
export type TextRange = [number, number]

/** Der Text gefaltet, dazu je gefaltetem Zeichen die Stelle im Original */
function foldWithSource(text: string): { folded: string; source: number[] } {
  let folded = ''
  const source: number[] = []
  let at = 0
  for (const sign of text) {
    const part = fold(sign)
    folded += part
    for (let index = 0; index < part.length; index += 1) source.push(at)
    at += sign.length
  }
  return { folded, source }
}

/** Die Anfänge der Wörter im gefalteten Text */
function wordStarts(folded: string): number[] {
  const starts: number[] = []
  let at = 0
  for (const word of folded.split(WORD_BREAK)) {
    at = folded.indexOf(word, at)
    if (word !== '') starts.push(at)
    at += word.length
  }
  return starts
}

/** Die Stellen eines Suchworts im gefalteten Text; leer: kein Treffer */
function positionsOf(folded: string, wanted: string): number[] {
  const positions: number[] = []
  for (
    let at = folded.indexOf(wanted);
    at !== -1;
    at = folded.indexOf(wanted, at + wanted.length)
  ) {
    for (let index = at; index < at + wanted.length; index += 1) positions.push(index)
  }
  if (positions.length > 0) return positions
  const starts = wordStarts(folded)
  const initials = starts.map((start) => folded.charAt(start)).join('')
  const first = initials.indexOf(wanted)
  if (first !== -1) return starts.slice(first, first + wanted.length)
  return looseMatch(folded, wanted) ?? []
}

/** Die Stücke des Textes, die zur Suche passen: sortiert, Angrenzendes zusammengelegt */
export function matchRanges(text: string, query: string): TextRange[] {
  const words = query.trim().split(/\s+/).filter(Boolean).map(fold)
  if (words.length === 0) return []
  const { folded, source } = foldWithSource(text)
  const positions = [...new Set(words.flatMap((word) => positionsOf(folded, word)))].sort(
    (a, b) => a - b,
  )
  const ranges: TextRange[] = []
  for (const position of positions) {
    const from = source[position] ?? 0
    // Bis zum nächsten gefalteten Zeichen: So gehören abgesetzte Akzente zum Buchstaben
    const to = source[position + 1] ?? text.length
    const last = ranges.at(-1)
    if (last && last[1] >= from) last[1] = Math.max(last[1], to)
    else ranges.push([from, to])
  }
  return ranges
}
