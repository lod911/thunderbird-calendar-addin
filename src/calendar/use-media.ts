import { useEffect, useState } from 'preact/hooks'

/** Ob die Medienabfrage gerade zutrifft, z. B. `(max-width: 1179px)`; folgt der Fenstergrösse */
export function useMedia(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const list = window.matchMedia(query)
    const update = () => setMatches(list.matches)
    update()
    list.addEventListener('change', update)
    return () => list.removeEventListener('change', update)
  }, [query])
  return matches
}
