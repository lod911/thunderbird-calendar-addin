// Woher das Feld «Ort» seine Vorschläge nimmt (K10.4): Thunderbirds Kalender und Adressbücher,
// und auf Wunsch zwei offene Dienste im Netz.
import type { CalendarItems } from '../core/calendar/types'
import {
  contactPlaces,
  type Place,
  parsePhoton,
  parseSwisstopo,
  photonUrl,
  swisstopoUrl,
  usedPlaces,
} from '../core/places/places'

/** So weit zurück und voraus zählen Termine als «schon verwendet» */
const YEAR_MS = 365 * 24 * 60 * 60 * 1000
const TIMEOUT_MS = 6_000

interface AddressBooksApi {
  list(): Promise<{ id: string; remote?: boolean }[]>
  contacts: { list(parentId: string): Promise<{ vCard?: string }[]> }
}

/** Die vCards aller Adressbücher im Profil; LDAP-Bücher schlagen nur auf dem Server nach */
async function contactCards(): Promise<string[]> {
  const { addressBooks } = messenger as unknown as { addressBooks?: AddressBooksApi }
  if (!addressBooks) return []
  const books = (await addressBooks.list()).filter((book) => !book.remote)
  const lists = await Promise.all(
    books.map((book) => addressBooks.contacts.list(book.id).catch(() => [])),
  )
  return lists.flat().flatMap(({ vCard }) => (typeof vCard === 'string' ? [vCard] : []))
}

/**
 * Orte aus den Terminen eines Jahres zurück und voraus, dahinter die Anschriften aus dem
 * Adressbuch. Ist eine der Quellen nicht lesbar, gilt die andere.
 */
export async function localPlaces(
  getItems: (startMs: number, endMs: number) => Promise<CalendarItems[]>,
  nowMs: number,
): Promise<Place[]> {
  const [used, contacts] = await Promise.all([
    getItems(nowMs - YEAR_MS, nowMs + YEAR_MS)
      .then((lists) => usedPlaces(lists.flatMap(({ items }) => items)))
      .catch(() => []),
    contactCards()
      .then(contactPlaces)
      .catch(() => []),
  ])
  return [...used, ...contacts]
}

async function ask(url: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(url, {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
  })
  if (!response.ok) throw new Error(`Ortssuche nicht abrufbar: HTTP ${response.status}`)
  return response.json()
}

/**
 * Adressen von geo.admin.ch (Schweiz), dahinter Orte von Photon (OpenStreetMap). Fällt ein
 * Dienst aus, gelten die Treffer des anderen. Hinaus geht nur die Eingabe.
 */
export async function onlinePlaces(query: string, signal: AbortSignal): Promise<Place[]> {
  const [swisstopo, photon] = await Promise.all([
    ask(swisstopoUrl(query), signal)
      .then(parseSwisstopo)
      .catch(() => []),
    ask(photonUrl(query), signal)
      .then(parsePhoton)
      .catch(() => []),
  ])
  return [...swisstopo, ...photon]
}
