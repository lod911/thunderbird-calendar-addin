// Das Einstellungs-Gespräch zwischen den Linus-Add-ins: Jedes beschreibt seine Einstellungen als
// Abschnitte mit Feldern, und jedes zeigt die Beschreibungen der anderen in seinem Dialog
// «Einstellungen». Gespeichert wird immer beim Add-in, dem die Einstellung gehört.
//
//   Frage:   { type: 'settings' }  oder  { type: 'setSetting', key, value }
//   Antwort: { name, sections, changed? }; bei `setSetting` der Stand danach
//
// Was von einem anderen Add-in kommt, wird geprüft: Unbekanntes fällt weg.

export interface SettingOption {
  value: string
  label: string
}

interface FieldBase {
  key: string
  label: string
  /** Steht unter dem Feld */
  hint?: string
  /** Das Feld ist gesperrt; der Hinweis sagt, warum */
  disabled?: boolean
}

export type SettingField =
  /** Auswahl: der Wert reist als Text, auch wenn er eine Zahl ist */
  | (FieldBase & { kind: 'select'; value: string; options: SettingOption[] })
  | (FieldBase & { kind: 'check'; value: boolean })
  /** Farbe als `#rrggbb`; leer: wie vorgegeben. `setSetting` mit leerem Wert stellt die Vorgabe her. */
  | (FieldBase & { kind: 'color'; value: string })

export interface SettingSection {
  id: string
  title: string
  fields: SettingField[]
}

/** Die Frage: nach der Beschreibung, oder mit einem neuen Wert für ein Feld */
export type SettingsRequest =
  { type: 'settings' } | { type: 'setSetting'; key: string; value: string | boolean }

/** Die Antwort auf `settings` und `setSetting` */
export interface SettingsAnswer {
  /** So heisst das Add-in in Thunderbird */
  name: string
  sections: SettingSection[]
  /** Nur bei `setSetting`: Der Wert wurde angenommen */
  changed?: boolean
}

export const LINUS_MAIL_ID = 'mail-addin@lod911'
export const LINUS_CALENDAR_ID = 'calendar-addin@lod911'

/**
 * Die Linus-Add-ins in der festen Reihenfolge ihrer Gruppen. `slug` trennt im Dialog die
 * Abschnitte und Felder der Add-ins voneinander.
 */
const LINUS_ADDONS = [
  { id: LINUS_MAIL_ID, name: 'Linus-Editor', slug: 'editor' },
  { id: LINUS_CALENDAR_ID, name: 'Linus-Kalender', slug: 'calendar' },
  { id: 'mail-viewer-addin@lod911', name: 'Linus-Mail-Viewer', slug: 'viewer' },
  { id: 'search-addin@lod911', name: 'Linus-Suche', slug: 'search' },
] as const

export interface Sibling {
  id: string
  /** Gilt, solange das Add-in sich nicht selbst nennt */
  name: string
  slug: string
}

/** Die anderen Linus-Add-ins: Nur sie werden gefragt, und nur ihnen wird geantwortet */
export const SIBLINGS: readonly Sibling[] = LINUS_ADDONS.filter(
  ({ id }) => id !== LINUS_CALENDAR_ID,
)

export const isSibling = (addonId: unknown): boolean => SIBLINGS.some(({ id }) => id === addonId)

/** Was ein Geschwister-Add-in über seine Einstellungen sagt, geprüft */
export interface SiblingSettings {
  addonId: string
  name: string
  sections: SettingSection[]
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isText = (value: unknown): value is string => typeof value === 'string' && value !== ''

export const HEX_COLOR = /^#[0-9a-f]{6}$/i

function parseOptions(value: unknown): SettingOption[] | null {
  if (!Array.isArray(value) || value.length === 0) return null
  const options = value.filter(
    (option): option is SettingOption =>
      isRecord(option) && typeof option.value === 'string' && isText(option.label),
  )
  return options.length === value.length
    ? options.map(({ value: optionValue, label }) => ({ value: optionValue, label }))
    : null
}

function parseField(value: unknown): SettingField | null {
  if (!isRecord(value) || !isText(value.key) || !isText(value.label)) return null
  const base = {
    key: value.key,
    label: value.label,
    ...(isText(value.hint) && { hint: value.hint }),
    ...(value.disabled === true && { disabled: true }),
  }
  if (value.kind === 'check') {
    return typeof value.value === 'boolean' ? { ...base, kind: 'check', value: value.value } : null
  }
  if (typeof value.value !== 'string') return null
  if (value.kind === 'color') {
    return value.value === '' || HEX_COLOR.test(value.value)
      ? { ...base, kind: 'color', value: value.value.toLowerCase() }
      : null
  }
  if (value.kind !== 'select') return null
  const options = parseOptions(value.options)
  return options ? { ...base, kind: 'select', value: value.value, options } : null
}

function parseSections(value: unknown[]): SettingSection[] {
  // Schlüssel und Kennungen benennen im Dialog Felder und Abschnitte: Jede gilt nur einmal
  const seenKeys = new Set<string>()
  const seenIds = new Set<string>()
  return value.flatMap((section): SettingSection[] => {
    if (!isRecord(section) || !isText(section.id) || !isText(section.title)) return []
    if (seenIds.has(section.id)) return []
    const fields = (Array.isArray(section.fields) ? section.fields : [])
      .map(parseField)
      .filter((field) => field !== null)
      .filter((field) => {
        if (seenKeys.has(field.key)) return false
        seenKeys.add(field.key)
        return true
      })
    if (fields.length === 0) return []
    seenIds.add(section.id)
    return [{ id: section.id, title: section.title, fields }]
  })
}

/**
 * `null`: Das Add-in ist nicht installiert, abgeschaltet, kennt die Frage nicht, oder es hat
 * nichts gesagt, was sich zeigen lässt. Dann fehlt seine Gruppe.
 */
export function parseSiblingSettings(addonId: string, answer: unknown): SiblingSettings | null {
  const sibling = SIBLINGS.find(({ id }) => id === addonId)
  if (!sibling || !isRecord(answer) || !Array.isArray(answer.sections)) return null
  const sections = parseSections(answer.sections)
  if (sections.length === 0) return null
  const named = typeof answer.name === 'string' ? answer.name.trim() : ''
  return { addonId, name: named || sibling.name, sections }
}
