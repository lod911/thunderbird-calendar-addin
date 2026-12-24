// Ort im Mailtext (V39): eine Adresse mit Hausnummer oder ein Raum mit Nummer. Nur ein Vorschlag
// für das Feld «Ort»; Zitiertes zählt nicht.
import { quotedAt } from './quoted'

const B = String.raw`(?<![\p{L}\d])`
const E = String.raw`(?![\p{L}\d])`
const STREET_ENDINGS =
  'strasse|straße|str\\.|gasse|gässli|weg|platz|allee|quai|ring|rain|damm|ufer|steig|matte'
const ENGLISH_STREETS =
  'Street|St\\.?|Road|Rd\\.?|Avenue|Ave\\.?|Lane|Drive|Square|Boulevard|Blvd\\.?'
const ROOMS =
  'Sitzungszimmer|Besprechungszimmer|Konferenzraum|Schulungsraum|Raum|Saal|Zimmer|Meeting Room|Conference Room|Room'

const PLACES = [
  // «Seestrasse 12», «Bahnhofstr. 5a»
  new RegExp(`${B}\\p{Lu}[\\p{L}-]*(?:${STREET_ENDINGS})\\s+\\d{1,4}(?:\\s?[a-z])?${E}`, 'gu'),
  // «12 Main Street»
  new RegExp(
    `${B}\\d{1,5}\\s+(?:\\p{Lu}[\\p{L}']*\\s+){1,3}(?:${ENGLISH_STREETS})(?![\\p{L}])`,
    'gu',
  ),
  // «Sitzungszimmer 2», «Raum B12»: nur mit Nummer oder einem Buchstaben samt Nummer
  new RegExp(`${B}(?:${ROOMS})\\s+(?:\\d[\\p{L}\\d.-]*|\\p{Lu}\\d+)${E}`, 'gu'),
]

/** @returns Der erste Ort im nicht zitierten Text, sonst `null` */
export function detectPlace(text: string): string | null {
  const isQuoted = quotedAt(text)
  let first: RegExpExecArray | null = null
  for (const pattern of PLACES) {
    for (const match of text.matchAll(pattern)) {
      if (isQuoted(match.index)) continue
      if (!first || match.index < first.index) first = match
      break
    }
  }
  return first ? first[0].replace(/\s+/g, ' ').replace(/[.,]$/, '') : null
}
