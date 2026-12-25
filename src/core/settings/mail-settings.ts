// Die Einstellungen des Add-ins Linus-Mail, wie es sie über die Brücke beschreibt (K8.8). Der
// Dialog «Einstellungen» zeigt sie neben den eigenen. Was von einem anderen Add-in kommt, wird
// geprüft: Unbekanntes fällt weg.

export interface MailSettingOption {
  value: string
  label: string
}

export interface MailSettingField {
  key: string
  kind: 'select' | 'check'
  label: string
  /** Steht unter dem Feld */
  hint?: string
  /** Auswahl: der Wert als Text; Haken: gesetzt oder nicht */
  value: string | boolean
  options?: MailSettingOption[]
}

export interface MailSettingSection {
  id: string
  title: string
  fields: MailSettingField[]
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isText = (value: unknown): value is string => typeof value === 'string' && value !== ''

function parseOptions(value: unknown): MailSettingOption[] | null {
  if (!Array.isArray(value) || value.length === 0) return null
  const options = value.filter(
    (option): option is MailSettingOption =>
      isRecord(option) && typeof option.value === 'string' && isText(option.label),
  )
  return options.length === value.length
    ? options.map(({ value: optionValue, label }) => ({ value: optionValue, label }))
    : null
}

function parseField(value: unknown): MailSettingField | null {
  if (!isRecord(value) || !isText(value.key) || !isText(value.label)) return null
  const base = {
    key: value.key,
    label: value.label,
    ...(isText(value.hint) && { hint: value.hint }),
  }
  if (value.kind === 'check') {
    return typeof value.value === 'boolean' ? { ...base, kind: 'check', value: value.value } : null
  }
  if (value.kind !== 'select' || typeof value.value !== 'string') return null
  const options = parseOptions(value.options)
  return options ? { ...base, kind: 'select', value: value.value, options } : null
}

/** `null`: Linus-Mail ist nicht da, oder seine Version beschreibt keine Einstellungen */
export function parseMailSections(answer: unknown): MailSettingSection[] | null {
  if (!isRecord(answer) || !Array.isArray(answer.sections)) return null
  const sections = answer.sections.flatMap((section): MailSettingSection[] => {
    if (!isRecord(section) || !isText(section.id) || !isText(section.title)) return []
    const fields = (Array.isArray(section.fields) ? section.fields : [])
      .map(parseField)
      .filter((field) => field !== null)
    return fields.length > 0 ? [{ id: section.id, title: section.title, fields }] : []
  })
  return sections.length > 0 ? sections : null
}
