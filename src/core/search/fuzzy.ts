// Unscharfe Suche für Befehle und Einstellungen: Rangstufen von «gleich» bis «die Zeichen kommen
// der Reihe nach vor». Akzente, Umlaute und Gross/Klein zählen nicht.

export const RANK = {
  equal: 7,
  startsWith: 6,
  wordStartsWith: 5,
  contains: 4,
  acronym: 3,
  /** Lose Treffer liegen zwischen `matches` und `acronym`, je enger, desto höher */
  matches: 1,
  none: 0,
} as const

/** Klein und ohne Akzente: «Übersicht» wird «ubersicht» */
export const fold = (text: string): string =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

export const WORD_BREAK = /[\s\-:/.,;()«»"']+/

const acronymOf = (folded: string): string =>
  folded
    .split(WORD_BREAK)
    .map((word) => word.charAt(0))
    .join('')

/** Ein loser Treffer darf höchstens doppelt so lang sein wie die Suche: sonst ist er Zufall */
const MAX_SPREAD = 2

/**
 * Die Stellen der kürzesten Strecke, auf der die Zeichen der Suche der Reihe nach vorkommen;
 * `null`: keine, oder die Strecke ist zu lang. Beide Texte sind schon gefaltet.
 */
export function looseMatch(folded: string, query: string): number[] | null {
  const first = query.charAt(0)
  let best: number[] | null = null
  const spreadOf = (positions: number[]) => (positions.at(-1) ?? 0) + 1 - (positions[0] ?? 0)
  for (let from = folded.indexOf(first); from !== -1; from = folded.indexOf(first, from + 1)) {
    const positions: number[] = []
    let at = from
    for (const sign of query) {
      at = folded.indexOf(sign, at)
      if (at === -1) break
      positions.push(at)
      at += 1
    }
    // Fehlt ein Zeichen ab hier, fehlt es auch ab jeder späteren Stelle
    if (at === -1) break
    if (best === null || spreadOf(positions) < spreadOf(best)) best = positions
  }
  return best !== null && spreadOf(best) <= query.length * MAX_SPREAD ? best : null
}

const looseSpread = (folded: string, query: string): number | null => {
  const positions = looseMatch(folded, query)
  return positions && (positions.at(-1) ?? 0) + 1 - (positions[0] ?? 0)
}

/** Rang eines Textes für ein Suchwort; `RANK.none`: kein Treffer */
export function rankText(text: string, query: string): number {
  const wanted = fold(query.trim())
  if (wanted === '') return RANK.equal
  const folded = fold(text)
  if (folded === wanted) return RANK.equal
  if (folded.startsWith(wanted)) return RANK.startsWith
  const at = folded.indexOf(wanted)
  if (at > 0) {
    return WORD_BREAK.test(folded.charAt(at - 1)) ? RANK.wordStartsWith : RANK.contains
  }
  if (acronymOf(folded).includes(wanted)) return RANK.acronym
  const spread = looseSpread(folded, wanted)
  return spread === null ? RANK.none : RANK.matches + wanted.length / spread
}

/**
 * Rang für eine Suche aus mehreren Wörtern über mehrere Texte: Jedes Wort muss in einem der
 * Texte vorkommen; es zählt je Wort der beste Text. `0`: kein Treffer.
 */
export function rankQuery(texts: readonly string[], query: string): number {
  const words = query.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return RANK.equal
  let total = 0
  for (const word of words) {
    const best = Math.max(RANK.none, ...texts.map((text) => rankText(text, word)))
    if (best === RANK.none) return 0
    total += best
  }
  return total / words.length
}

/** Die Treffer, die besten zuoberst; bei gleichem Rang bleibt die Reihenfolge der Liste */
export function sortedByRank<T>(
  list: readonly T[],
  query: string,
  textsOf: (entry: T) => readonly string[],
): T[] {
  if (query.trim() === '') return [...list]
  return list
    .map((entry, index) => ({ entry, index, rank: rankQuery(textsOf(entry), query) }))
    .filter(({ rank }) => rank > 0)
    .sort((a, b) => b.rank - a.rank || a.index - b.index)
    .map(({ entry }) => entry)
}
