// Das Einstellungs-Gespräch zwischen den Linus-Add-ins: Jedes beschreibt seine Einstellungen als
// Abschnitte mit Feldern, und jedes zeigt die Beschreibungen der anderen in seinem Dialog
// «Einstellungen». Gespeichert wird immer beim Add-in, dem die Einstellung gehört.
//
//   Frage:   { type: 'settings' }  oder  { type: 'setSetting', key, value }
//   Antwort: { name, sections, changed?, subgroup?, quickActions? }; bei `setSetting` der Stand danach
//
// Was von einem anderen Add-in kommt, wird geprüft: Unbekanntes fällt weg.
import { addonOf, LINUS_MAIL_ID } from './addons'

export interface SettingOption {
  value: string
  label: string
}

interface FieldBase {
  key: string
  label: string
  /** Steht unter dem Feld */
  hint?: string
  /** Einzelheiten, die erst erscheinen, wenn die Maus über dem Feld steht (Tooltip) */
  tip?: string
  /** Das Feld ist gesperrt; der Hinweis sagt, warum */
  disabled?: boolean
}

export type SettingField =
  /** Auswahl: der Wert reist als Text, auch wenn er eine Zahl ist */
  | (FieldBase & { kind: 'select'; value: string; options: SettingOption[] })
  | (FieldBase & { kind: 'check'; value: boolean })
  /** Farbe als `#rrggbb`; leer: wie vorgegeben. `setSetting` mit leerem Wert stellt die Vorgabe her. */
  | (FieldBase & {
      kind: 'color'
      value: string
      /** Die Farbe, die ohne eigene Wahl gilt, wo das Add-in sie kennt; das Farbfeld zeigt sie */
      fallback?: string
    })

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
  /** Name der einklappbaren Untergruppe, in der alle Abschnitte stehen */
  subgroup?: string
  /** Nur Linus-Mail: Es beantwortet auch `quickActions` und `changeQuickActions` */
  quickActions?: boolean
}

/** Was ein Linus-Add-in über seine Einstellungen sagt, geprüft */
export interface SiblingSettings {
  addonId: string
  name: string
  sections: SettingSection[]
  subgroup?: string
  /** Der Eintrag «Quick Actions» gehört in diese Gruppe */
  quickActions?: true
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
    ...(isText(value.tip) && { tip: value.tip }),
    ...(value.disabled === true && { disabled: true }),
  }
  if (value.kind === 'check') {
    return typeof value.value === 'boolean' ? { ...base, kind: 'check', value: value.value } : null
  }
  if (typeof value.value !== 'string') return null
  if (value.kind === 'color') {
    if (value.value !== '' && !HEX_COLOR.test(value.value)) return null
    const fallback =
      typeof value.fallback === 'string' && HEX_COLOR.test(value.fallback)
        ? { fallback: value.fallback.toLowerCase() }
        : {}
    return { ...base, kind: 'color', value: value.value.toLowerCase(), ...fallback }
  }
  if (value.kind !== 'select') return null
  const options = parseOptions(value.options)
  // Ein Wert, der nicht zur Wahl steht, liesse die Auswahl etwas Falsches zeigen
  const selected = value.value
  return options?.some((option) => option.value === selected)
    ? { ...base, kind: 'select', value: selected, options }
    : null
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
 * `null`: Das Add-in ist nicht installiert, abgeschaltet oder kennt die Frage nicht. Dann fehlt
 * seine Gruppe. Ein Add-in ohne Einstellungen antwortet mit einer leeren Liste: Seine Gruppe zeigt
 * nur «Über».
 */
export function parseSiblingSettings(addonId: string, answer: unknown): SiblingSettings | null {
  const sibling = addonOf(addonId)
  if (!sibling || !isRecord(answer) || !Array.isArray(answer.sections)) return null
  const sections = parseSections(answer.sections)
  const textOf = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
  const subgroup = textOf(answer.subgroup)
  return {
    addonId,
    name: textOf(answer.name) || sibling.name,
    sections,
    ...(subgroup && { subgroup }),
    ...(addonId === LINUS_MAIL_ID && answer.quickActions === true && { quickActions: true }),
  }
}
