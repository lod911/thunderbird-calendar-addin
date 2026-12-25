// Vorschläge für das Feld «Ort» (K10.4): Orte aus bisherigen Terminen und Anschriften aus dem
// Adressbuch, ohne Netz. Dazu, nur wenn eingeschaltet, Adressen von geo.admin.ch und Orte aus
// OpenStreetMap über Photon.
import type { Item } from '../calendar/types'
import { fold, sortedByRank } from '../search/fuzzy'

export type PlaceSource = 'used' | 'contact' | 'swisstopo' | 'osm'

export interface Place {
  /** Was ins Feld «Ort» kommt */
  text: string
  source: PlaceSource
  /** Steht in der Liste daneben, z. B. der Name der Person zur Anschrift */
  detail?: string
}

/** Ab so vielen Zeichen gehen Anfragen ins Netz */
export const ONLINE_MIN_LENGTH = 3
/** So viele Treffer je Dienst */
const ONLINE_LIMIT = 5

const tidy = (text: string): string => text.replace(/\s+/g, ' ').trim()
/** Gleich Geschriebenes, ohne Rücksicht auf Gross/Klein, Akzente und Leerraum */
const sameAs = (text: string): string => fold(tidy(text))

/** Die Orte dieser Einträge: der häufigste zuerst, bei Gleichstand der jüngste */
export function usedPlaces(items: Item[]): Place[] {
  const seen = new Map<string, { text: string; count: number; lastMs: number }>()
  for (const { location, startMs } of items) {
    const text = tidy(location)
    if (text === '') continue
    const key = sameAs(text)
    const at = startMs ?? 0
    const known = seen.get(key)
    if (!known) seen.set(key, { text, count: 1, lastMs: at })
    else {
      known.count += 1
      if (at >= known.lastMs) Object.assign(known, { text, lastMs: at })
    }
  }
  return [...seen.values()]
    .sort((a, b) => b.count - a.count || b.lastMs - a.lastMs)
    .map(({ text }) => ({ text, source: 'used' }))
}

/** Die Zeilen einer vCard; gefaltete Zeilen sind wieder eine */
const cardLines = (vCard: string): string[] => vCard.replace(/\r?\n[ \t]/g, '').split(/\r?\n/)

/** Teilt an `;` und löst die Maskierungen der vCard auf */
function cardParts(value: string): string[] {
  const parts = ['']
  for (let at = 0; at < value.length; at += 1) {
    const sign = value.charAt(at)
    if (sign === '\\') {
      const next = value.charAt(at + 1)
      parts[parts.length - 1] += next === 'n' || next === 'N' ? ' ' : next
      at += 1
    } else if (sign === ';') parts.push('')
    else parts[parts.length - 1] += sign
  }
  return parts.map(tidy)
}

/** Der Wert der ersten Zeile mit diesem Namen, z. B. `FN` oder `item1.FN;…` */
function cardValue(lines: string[], name: string): string | null {
  const pattern = new RegExp(`^(?:[\\w-]+\\.)?${name}(?:;[^:]*)?:(.*)$`, 'i')
  for (const line of lines) {
    const found = pattern.exec(line)
    if (found) return found[1] ?? ''
  }
  return null
}

const SWISS = new Set(['', 'schweiz', 'suisse', 'svizzera', 'switzerland', 'ch'])

/** «Strasse, PLZ Ort», das Land nur, wenn es nicht die Schweiz ist */
function addressText(street: string, postcode: string, city: string, country: string): string {
  const town = tidy(`${postcode} ${city}`)
  return [street, town, SWISS.has(fold(country)) ? '' : country].filter(Boolean).join(', ')
}

/** Die Anschriften dieser vCards, je mit dem Namen der Karte daneben */
export function contactPlaces(vCards: string[]): Place[] {
  const places: Place[] = []
  for (const vCard of vCards) {
    const lines = cardLines(vCard)
    const name =
      cardParts(cardValue(lines, 'FN') ?? '')[0] || cardParts(cardValue(lines, 'ORG') ?? '')[0]
    for (const line of lines) {
      const found = /^(?:[\w-]+\.)?ADR(?:;[^:]*)?:(.*)$/i.exec(line)
      if (!found) continue
      // Postfach; Zusatz; Strasse; Ort; Region; PLZ; Land
      const [, , street = '', city = '', , postcode = '', country = ''] = cardParts(found[1] ?? '')
      const text = addressText(street, postcode, city, country)
      if (text !== '') places.push({ text, source: 'contact', ...(name && { detail: name }) })
    }
  }
  return places
}

/** Die passenden Orte, die besten zuoberst. Was schon genau so im Feld steht, fehlt. */
export function suggestPlaces(places: Place[], query: string, limit = 6): Place[] {
  if (query.trim() === '') return []
  const typed = sameAs(query)
  return sortedByRank(
    places.filter((place) => sameAs(place.text) !== typed),
    query,
    (place) => (place.detail ? [place.text, place.detail] : [place.text]),
  ).slice(0, limit)
}

/** Mehrere Listen hintereinander; Gleiches steht nur einmal da, an seiner ersten Stelle */
export function mergePlaces(lists: Place[][], limit: number): Place[] {
  const seen = new Set<string>()
  const merged: Place[] = []
  for (const place of lists.flat()) {
    const key = sameAs(place.text)
    if (seen.has(key)) continue
    seen.add(key)
    merged.push(place)
  }
  return merged.slice(0, limit)
}

/**
 * geo.admin.ch nennt eine Strasse ohne Hausnummer als «Musterweg #, 3000 Bern». Liefert den Text
 * ohne die Raute und die Stelle, an der die Hausnummer hingehört; `null`, wenn keine fehlt.
 */
export function houseNumberGap(place: Place): { text: string; caret: number } | null {
  if (place.source !== 'swisstopo') return null
  const gap = / #(?=,| |$)/.exec(place.text)
  if (!gap) return null
  const caret = gap.index + 1
  return { text: place.text.slice(0, caret) + place.text.slice(caret + 1), caret }
}

export function swisstopoUrl(query: string): string {
  const url = new URL('https://api3.geo.admin.ch/rest/services/api/SearchServer')
  url.search = new URLSearchParams({
    type: 'locations',
    origins: 'address,zipcode,gg25',
    searchText: query,
    limit: String(ONLINE_LIMIT),
  }).toString()
  return url.href
}

export function photonUrl(query: string): string {
  const url = new URL('https://photon.komoot.io/api/')
  url.search = new URLSearchParams({ q: query, lang: 'de', limit: String(ONLINE_LIMIT) }).toString()
  return url.href
}

const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])
const text = (value: unknown): string => (typeof value === 'string' ? tidy(value) : '')

/** Die Treffer von geo.admin.ch. Ihr Text hebt PLZ und Ort mit `<b>` hervor. */
export function parseSwisstopo(answer: unknown): Place[] {
  const places: Place[] = []
  for (const result of list(record(answer).results)) {
    const label = text(record(record(result).attrs).label)
    // «Musterweg 1 <b>3000 Bern</b>»: Vor dem Hervorgehobenen steht die Strasse
    const plain = tidy(label.replace(/(\S)\s*<b>/i, '$1, ').replace(/<[^>]*>/g, ''))
    if (plain !== '') places.push({ text: plain, source: 'swisstopo' })
  }
  return places
}

/** Die Treffer von Photon (Daten von OpenStreetMap) */
export function parsePhoton(answer: unknown): Place[] {
  const places: Place[] = []
  for (const feature of list(record(answer).features)) {
    const p = record(record(feature).properties)
    const street = tidy(`${text(p.street)} ${text(p.housenumber)}`)
    const address = addressText(
      street,
      text(p.postcode),
      text(p.city),
      text(p.countrycode).toLowerCase() === 'ch' ? '' : text(p.country),
    )
    const name = text(p.name)
    const full = [name === street ? '' : name, address].filter(Boolean).join(', ')
    if (full !== '') places.push({ text: full, source: 'osm' })
  }
  return places
}
