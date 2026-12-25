// Die Zeilen der Einstellungen von Linus-Mail (K8.8). Linus-Mail beschreibt seine Felder selbst;
// hier werden sie gezeichnet wie die eigenen. Gespeichert wird bei Linus-Mail.
import { type ComponentType, createContext } from 'preact'
import { useContext } from 'preact/hooks'
import type { MailSettingSection } from '../../core/settings/mail-settings'
import { Marked } from './Marked'
import type { SettingsRow } from './rows'

/** Trennt die Abschnitte von Linus-Mail von den eigenen; «mail» heisst schon ein eigener */
export const EDITOR_PREFIX = 'editor-'

export interface MailSettingsState {
  sections: MailSettingSection[]
  change(key: string, value: string | boolean): void
}

export const MailSettingsContext = createContext<MailSettingsState | null>(null)

function MailRow({ name }: { name: string }) {
  const state = useContext(MailSettingsContext)
  const field = state?.sections
    .flatMap((section) => section.fields)
    .find((candidate) => candidate.key === name)
  if (!state || !field) return null
  const id = `editor-setting-${field.key}`
  const hint = field.hint && (
    <p id={`${id}-hint`} class="sub">
      <Marked text={field.hint ?? ''} />
    </p>
  )
  const describedBy = field.hint ? `${id}-hint` : undefined
  if (field.kind === 'check') {
    return (
      <div class="row chkrow">
        <label class="chk">
          <input
            type="checkbox"
            data-mk={field.key}
            checked={field.value === true}
            aria-describedby={describedBy}
            onChange={(event) => state.change(field.key, event.currentTarget.checked)}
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
    <div class="row wrap">
      <label class="rl" for={id}>
        <Marked text={field.label} />
      </label>
      <select
        id={id}
        data-mk={field.key}
        aria-describedby={describedBy}
        value={String(field.value)}
        onChange={(event) => state.change(field.key, event.currentTarget.value)}
      >
        {field.options?.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {hint}
    </div>
  )
}

// Je Feld immer derselbe Baustein: Sonst entstünde das Feld nach jeder Änderung neu und verlöre
// den Fokus
const views = new Map<string, ComponentType>()

function viewOf(name: string): ComponentType {
  let view = views.get(name)
  if (!view) {
    view = () => <MailRow name={name} />
    views.set(name, view)
  }
  return view
}

/** Die Felder als Zeilen, wie die Suche und die Abschnitte sie brauchen */
export function mailRows(sections: MailSettingSection[]): SettingsRow[] {
  return sections.flatMap((section) =>
    section.fields.map((field) => ({
      id: `${EDITOR_PREFIX}${field.key}`,
      section: `${EDITOR_PREFIX}${section.id}`,
      title: field.label,
      keywords: [...(field.options ?? []).map((option) => option.label), field.hint ?? ''],
      View: viewOf(field.key),
    })),
  )
}
