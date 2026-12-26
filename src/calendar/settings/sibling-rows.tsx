// Die Zeilen der Einstellungen der anderen Linus-Add-ins (Einstellungs-Gespräch). Jedes Add-in
// beschreibt seine Felder selbst; hier werden sie gezeichnet wie die eigenen. Gespeichert wird
// beim Add-in, dem die Einstellung gehört.
import { type ComponentType, createContext } from 'preact'
import { useContext } from 'preact/hooks'
import { type SettingField, SIBLINGS, type SiblingSettings } from '../../core/settings/conversation'
import { t } from '../app-context'
import { Marked } from './Marked'
import type { SettingsRow } from './rows'

export interface SiblingSettingsState {
  /** Die Add-ins, die geantwortet haben, in der festen Reihenfolge */
  groups: SiblingSettings[]
  change(addonId: string, key: string, value: string | boolean): void
}

export const SiblingSettingsContext = createContext<SiblingSettingsState | null>(null)

/**
 * Trennt Abschnitte und Felder der Add-ins voneinander und von den eigenen: «mail» heisst schon
 * ein eigener Abschnitt, und zwei Add-ins dürfen denselben Schlüssel verwenden.
 */
const slugOf = (addonId: string): string =>
  SIBLINGS.find((sibling) => sibling.id === addonId)?.slug ?? 'other'

/** So heisst der Abschnitt eines anderen Add-ins im Dialog */
export const siblingSectionId = (addonId: string, sectionId: string): string =>
  `${slugOf(addonId)}-${sectionId}`

interface FieldProps {
  id: string
  field: SettingField
  describedBy: string | undefined
  change(value: string | boolean): void
}

/** Farbe: Das Farbfeld kennt kein «leer»; ohne eigene Wahl ist es blass und zeigt keine Farbe an */
function ColorField({ id, field, describedBy, change }: FieldProps) {
  const isUnset = field.value === ''
  return (
    <span class="rc">
      <input
        id={id}
        type="color"
        class={isUnset ? 'unset' : undefined}
        data-mk={field.key}
        value={isUnset ? '#808080' : String(field.value)}
        disabled={field.disabled}
        aria-describedby={describedBy}
        // Erst beim Schliessen der Farbwahl: nicht bei jeder Bewegung eine Nachricht ans Add-in
        onChange={(event) => change(event.currentTarget.value)}
      />
      <button
        type="button"
        class="btn"
        data-reset={field.key}
        disabled={field.disabled || isUnset}
        onClick={() => change('')}
      >
        {t('settingsTodayColorReset')}
      </button>
    </span>
  )
}

function SiblingRow({ addonId, name }: { addonId: string; name: string }) {
  const state = useContext(SiblingSettingsContext)
  const field = state?.groups
    .find((group) => group.addonId === addonId)
    ?.sections.flatMap((section) => section.fields)
    .find((candidate) => candidate.key === name)
  if (!state || !field) return null
  const slug = slugOf(addonId)
  const id = `${slug}-setting-${field.key}`
  const change = (value: string | boolean) => state.change(addonId, field.key, value)
  const hint = field.hint && (
    <p id={`${id}-hint`} class="sub">
      <Marked text={field.hint} />
    </p>
  )
  const describedBy = field.hint ? `${id}-hint` : undefined
  if (field.kind === 'check') {
    return (
      <div class="row chkrow" data-from={slug}>
        <label class="chk">
          <input
            type="checkbox"
            data-mk={field.key}
            checked={field.value}
            disabled={field.disabled}
            aria-describedby={describedBy}
            onChange={(event) => change(event.currentTarget.checked)}
          />
          <span class="rl">
            <Marked text={field.label} />
          </span>
        </label>
        {hint}
      </div>
    )
  }
  return (
    <div class="row wrap" data-from={slug}>
      <label class="rl" for={id}>
        <Marked text={field.label} />
      </label>
      {field.kind === 'color' ? (
        <ColorField id={id} field={field} describedBy={describedBy} change={change} />
      ) : (
        <select
          id={id}
          data-mk={field.key}
          disabled={field.disabled}
          aria-describedby={describedBy}
          value={field.value}
          onChange={(event) => change(event.currentTarget.value)}
        >
          {field.options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      )}
      {hint}
    </div>
  )
}

// Je Feld immer derselbe Baustein: Sonst entstünde das Feld nach jeder Änderung neu und verlöre
// den Fokus
const views = new Map<string, ComponentType>()

function viewOf(addonId: string, name: string): ComponentType {
  const key = `${addonId} ${name}`
  let view = views.get(key)
  if (!view) {
    view = () => <SiblingRow addonId={addonId} name={name} />
    views.set(key, view)
  }
  return view
}

/** Die Felder als Zeilen, wie die Suche und die Abschnitte sie brauchen */
export function siblingRows(groups: SiblingSettings[]): SettingsRow[] {
  return groups.flatMap(({ addonId, sections }) =>
    sections.flatMap((section) =>
      section.fields.map((field) => ({
        id: `${slugOf(addonId)}-${field.key}`,
        section: siblingSectionId(addonId, section.id),
        title: field.label,
        keywords: [
          ...(field.kind === 'select' ? field.options.map((option) => option.label) : []),
          field.hint ?? '',
        ],
        View: viewOf(addonId, field.key),
      })),
    ),
  )
}
