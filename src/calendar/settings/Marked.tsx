// Hebt in den Treffern der Einstellungs-Suche die gefundenen Stellen hervor (K9.6).
import { createContext } from 'preact'
import { useContext } from 'preact/hooks'
import { matchRanges } from '../../core/search/highlight'

/** Die laufende Suche; leer ausserhalb der Trefferliste */
const SearchContext = createContext('')
export const SearchProvider = SearchContext.Provider

/** Der Text; während der Suche mit den Fundstellen in `<mark>` */
export function Marked({ text }: { text: string }) {
  const ranges = matchRanges(text, useContext(SearchContext))
  if (ranges.length === 0) return <>{text}</>
  const parts = []
  let at = 0
  for (const [from, to] of ranges) {
    if (from > at) parts.push(text.slice(at, from))
    parts.push(<mark key={from}>{text.slice(from, to)}</mark>)
    at = to
  }
  if (at < text.length) parts.push(text.slice(at))
  return <>{parts}</>
}
