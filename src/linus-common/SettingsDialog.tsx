// Der Dialog «Einstellungen» aller Linus-Add-ins: links Suchfeld und je Add-in eine Gruppe mit
// ihren Abschnitten, die sich einklappen lässt; rechts der gewählte Abschnitt oder die Treffer der
// Suche. Jedes Add-in beschreibt seine Einstellungen als Abschnitte mit Feldern; gezeichnet werden
// die eigenen und die der anderen auf dieselbe Art. Gespeichert wird beim Add-in, dem die
// Einstellung gehört.
import type { ComponentType, RefObject } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { AboutSection, type AboutTexts, GERMAN_ABOUT_TEXTS } from './AboutSection'
import type { LinusAbout } from './about'
import { addonOf, siblingsOf } from './addons'
import { rankQuery, sortedByRank } from './fuzzy'
import { Marked, SearchContext } from './Marked'
import { QuickActionsSection } from './QuickActionsSection'
import { GERMAN_QUICK_ACTIONS_TEXTS, type QuickActionsTexts } from './quick-action-texts'
import type { QuickActionsAccess } from './quick-actions'
import type { SettingField, SettingSection, SiblingSettings } from './settings'
import { keepTabInside } from './tab-trap'

export interface SettingsTexts {
  title: string
  close: string
  /** Was das Suchfeld tut, für Vorleseprogramme */
  search: string
  /** Steht blass im leeren Suchfeld */
  searchShort: string
  searchNone: string
  searchOpen: string
  loading: string
  loadFailed: string
  /** Der Knopf neben einer Farbe: zurück zur Vorgabe */
  colorReset: string
}

export const GERMAN_TEXTS: SettingsTexts = {
  title: 'Einstellungen',
  close: 'Schliessen',
  search: 'Einstellungen durchsuchen',
  searchShort: 'Suchen …',
  searchNone: 'Dazu gibt es keine Einstellung.',
  searchOpen: 'Öffnen',
  loading: 'Wird geladen …',
  loadFailed: 'Das liess sich nicht laden. Öffne die Einstellungen nochmals.',
  colorReset: 'Wie vorgegeben',
}

/** Ein eigener Abschnitt ohne Felder (etwa «Übertragen»); erst beim Öffnen geholt */
export interface ExtraSection {
  id: string
  title: string
  load(): Promise<{ default: ComponentType }>
}

/** Das Add-in, in dem der Dialog steht */
export interface OwnSettings {
  /** Kennung des Add-ins, etwa `calendar-addin@lod911` */
  id: string
  name: string
  /** Die eigenen Einstellungen, beschrieben wie für die anderen Add-ins */
  sections: SettingSection[]
  change(key: string, value: string | boolean): void
  /** Ein Satz unter einem Abschnitt, nach dessen Kennung */
  hints?: Record<string, string>
  /** Stehen nach den beschriebenen Abschnitten; die anderen Add-ins sehen sie nicht */
  extras?: ExtraSection[]
  /**
   * Name einer einklappbaren Untergruppe für die Abschnitte und `extras`; «Quick Actions» und
   * «Über» stehen daneben. Ohne Angabe stehen alle auf derselben Stufe.
   */
  subgroup?: string
  /** Der Eintrag «Quick Actions»; nur Linus-Mail hat ihn, die anderen zeigen ihn in dessen Gruppe */
  quickActions?: QuickActionsAccess
  /**
   * Was das Add-in von sich sagt (`buildAbout`). Steht als «Über» am Ende der Gruppe, mit
   * Change-Log, verwendeten Paketen und Lizenz in drei Tabs; erst beim Öffnen geholt.
   */
  about?(): Promise<LinusAbout>
}

/**
 * Der Weg zu den anderen Linus-Add-ins; `null`: Das Add-in fehlt oder beschreibt nichts. Nach
 * `setSetting` ohne Antwort verschwindet seine Gruppe aus dem Dialog.
 */
export interface SiblingAccess {
  settings(addonId: string): Promise<SiblingSettings | null>
  setSetting(addonId: string, key: string, value: string | boolean): Promise<SiblingSettings | null>
  /** Für «Über» in der Gruppe des anderen Add-ins; ohne Angabe fehlt der Eintrag dort */
  about?(addonId: string): Promise<LinusAbout | null>
  /**
   * Der Weg zu den Quick Actions von Linus-Mail (`quickActionsOver`), solange der Dialog offen ist
   * immer derselbe; ohne Angabe fehlt der Eintrag dort
   */
  quickActions?: QuickActionsAccess
}

export interface SettingsDialogProps {
  own: OwnSettings
  siblings: SiblingAccess
  onClose(): void
  /** Ohne Angabe deutsch */
  texts?: Partial<SettingsTexts>
  /** Die Texte von «Über»; ohne Angabe deutsch */
  aboutTexts?: Partial<AboutTexts>
  /** Die Texte von «Quick Actions»; ohne Angabe deutsch */
  quickActionsTexts?: Partial<QuickActionsTexts>
  /** Öffnet einen Link aus «Über» im Browser; ohne Angabe in einem neuen Fenster */
  openLink?(url: string): void
  /** Der Satz unter den Abschnitten eines anderen Add-ins */
  siblingHint?(addonId: string, name: string): string
  /** Der Abschnitt, der beim Öffnen gewählt ist; ohne Angabe der erste */
  initialSection?: string
  /** Was das Add-in jedem seiner Dialoge mitgibt, etwa das Verschieben am Kopf */
  useFrame?(root: RefObject<HTMLElement | null>): void
  /**
   * Der Dialog ist der einzige Inhalt eines Tabs (Schraubenschlüssel in der Add-on-Verwaltung):
   * kein abgedunkelter Hintergrund, und ein Klick daneben schliesst nichts. `onClose` schliesst
   * dann den Tab.
   */
  asPage?: boolean
}

const OWN = 'own'
/** Hier merkt sich der Dialog, welche Gruppen eingeklappt sind */
export const CLOSED_GROUPS_KEY = 'linus-settings-closed-groups'
/** Unter diesem Namen steht die Untergruppe einer Gruppe bei den eingeklappten */
const subgroupKey = (group: string): string => `${group}/sub`

interface Section {
  id: string
  /** `OWN` oder die Kennung eines anderen Add-ins */
  group: string
  /** Nur bei einem anderen Add-in: sein Name, für die Treffer der Suche */
  groupName?: string
  title: string
  hint?: string
  load?: ExtraSection['load']
  /** Steht in der Untergruppe */
  isNested?: boolean
  quickActions?: QuickActionsAccess
  /** Der Abschnitt «Über» dieser Gruppe */
  about?(): Promise<LinusAbout | null>
}

const ABOUT = 'about'
const QUICK_ACTIONS = 'quick-actions'

interface Row {
  id: string
  section: string
  group: string
  field: SettingField
}

/** Trennt Abschnitte und Felder der Add-ins voneinander und von den eigenen */
const slugOf = (addonId: string): string => addonOf(addonId)?.slug ?? 'other'

/** So heisst der Abschnitt eines anderen Add-ins im Dialog */
export const siblingSectionId = (addonId: string, sectionId: string): string =>
  `${slugOf(addonId)}-${sectionId}`

const keywordsOf = (field: SettingField): string[] => [
  ...(field.kind === 'select' ? field.options.map((option) => option.label) : []),
  field.hint ?? '',
  field.tip ?? '',
]

const headingOf = (section: Section | undefined): string =>
  section?.groupName ? `${section.groupName} · ${section.title}` : (section?.title ?? '')

function readClosed(): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(CLOSED_GROUPS_KEY) ?? '[]')
    return Array.isArray(stored) ? stored.filter((entry) => typeof entry === 'string') : []
  } catch {
    return []
  }
}

function storeClosed(closed: string[]): void {
  try {
    localStorage.setItem(CLOSED_GROUPS_KEY, JSON.stringify(closed))
  } catch {
    // Ohne Speicher gilt die Wahl, bis der Dialog schliesst
  }
}

interface FieldRowProps {
  row: Row
  resetLabel: string
  change(value: string | boolean): void
}

/** Eine Einstellung: eigene tragen `data-k`, die eines anderen Add-ins `data-mk` und `data-from` */
function FieldRow({ row, resetLabel, change }: FieldRowProps) {
  const { field, group } = row
  const isOwn = group === OWN
  const slug = isOwn ? undefined : slugOf(group)
  const id = isOwn ? `setting-${field.key}` : `${slug}-setting-${field.key}`
  const mark = isOwn ? { 'data-k': field.key } : { 'data-mk': field.key }
  const describedBy = field.hint ? `${id}-hint` : undefined
  const hint = field.hint && (
    <p id={`${id}-hint`} class="sub">
      <Marked text={field.hint} />
    </p>
  )
  if (field.kind === 'check') {
    return (
      <div class="row chkrow" data-from={slug} data-row={field.key} title={field.tip}>
        <label class="chk">
          <input
            type="checkbox"
            {...mark}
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
  const isUnset = field.value === ''
  return (
    <div class="row wrap" data-from={slug} data-row={field.key} title={field.tip}>
      <label class="rl" for={id}>
        <Marked text={field.label} />
      </label>
      {field.kind === 'color' ? (
        <span class="rc">
          {/* Das Farbfeld kennt kein «leer»: Ohne eigene Wahl zeigt es die Vorgabe oder ist blass */}
          <input
            id={id}
            type="color"
            class={isUnset && !field.fallback ? 'unset' : undefined}
            {...mark}
            value={isUnset ? (field.fallback ?? '#808080') : field.value}
            disabled={field.disabled}
            aria-describedby={describedBy}
            // Die eigene Farbe wirkt schon beim Ziehen; einem anderen Add-in geht erst die Wahl zu,
            // nicht jede Bewegung
            {...(isOwn
              ? { onInput: (event: InputEvent) => change((event.target as HTMLInputElement).value) }
              : { onChange: (event: Event) => change((event.target as HTMLInputElement).value) })}
          />
          <button
            type="button"
            class="btn"
            data-reset={field.key}
            disabled={field.disabled || isUnset}
            onClick={() => change('')}
          >
            {resetLabel}
          </button>
        </span>
      ) : (
        <select
          id={id}
          {...mark}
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

function LazyTab({ load, texts }: { load: ExtraSection['load']; texts: SettingsTexts }) {
  const [loaded, setLoaded] = useState<{ View: ComponentType } | 'loading' | 'failed'>('loading')
  useEffect(() => {
    let isCurrent = true
    load().then(
      (module) => isCurrent && setLoaded({ View: module.default }),
      (error: unknown) => {
        console.error('[Linus] Abschnitt der Einstellungen nicht geladen', error)
        if (isCurrent) setLoaded('failed')
      },
    )
    return () => {
      isCurrent = false
    }
  }, [load])
  if (loaded === 'loading') return <p class="hint">{texts.loading}</p>
  if (loaded === 'failed') return <p class="hint">{texts.loadFailed}</p>
  // `.lsx`: Hier drin gestaltet das Add-in; die Regeln des Dialogs halten sich zurück
  return (
    <div class="lsx">
      <loaded.View />
    </div>
  )
}

const noFrame = () => {}
const openInWindow = (url: string) => void window.open(url, '_blank', 'noopener')

export function SettingsDialog({
  own,
  siblings,
  onClose,
  texts: givenTexts,
  aboutTexts: givenAboutTexts,
  quickActionsTexts: givenQuickActionsTexts,
  openLink = openInWindow,
  siblingHint,
  initialSection,
  useFrame = noFrame,
  asPage = false,
}: SettingsDialogProps) {
  const texts = { ...GERMAN_TEXTS, ...givenTexts }
  const aboutTexts = { ...GERMAN_ABOUT_TEXTS, ...givenAboutTexts }
  const quickActionsTexts = { ...GERMAN_QUICK_ACTIONS_TEXTS, ...givenQuickActionsTexts }
  // Je Gruppe einmal gefragt, solange der Dialog offen ist: Der Wechsel zwischen den Abschnitten
  // fragt nicht nochmals, und «Über» lädt nicht neu, wenn der Dialog sich neu zeichnet
  const abouts = useRef(new Map<string, () => Promise<LinusAbout | null>>())
  const aboutOf = (group: string, ask: () => Promise<LinusAbout | null>) => {
    const known = abouts.current.get(group)
    if (known) return known
    let asked: Promise<LinusAbout | null> | undefined
    const once = () => {
      asked ??= ask()
      return asked
    }
    abouts.current.set(group, once)
    return once
  }
  const root = useRef<HTMLDivElement>(null)
  useFrame(root)
  const others = siblingsOf(own.id)
  const [groups, setGroups] = useState<SiblingSettings[]>([])
  const [selectedId, setSelectedId] = useState(initialSection ?? '')
  const [query, setQuery] = useState('')
  const [closed, setClosed] = useState(readClosed)

  // Fokus hinein und beim Schliessen zurück
  useEffect(() => {
    const before = document.activeElement
    root.current?.focus()
    return () => {
      if (before instanceof HTMLElement && before.isConnected) before.focus()
    }
  }, [])

  // In der festen Reihenfolge der Add-ins, gleich in welcher sie geantwortet haben
  const keep = (found: SiblingSettings) =>
    setGroups((known) => {
      const all = [...known.filter((group) => group.addonId !== found.addonId), found]
      return others.flatMap(({ id }) => all.filter((group) => group.addonId === id))
    })
  useEffect(() => {
    let isCurrent = true
    // Jedes für sich: Ein Add-in, das fehlt oder nicht antwortet, hält die anderen nicht auf
    for (const { id, name } of others) {
      siblings.settings(id).then(
        (found) => isCurrent && found && keep(found),
        (error: unknown) => console.error(`[Linus] ${name} nicht gefragt`, error),
      )
    }
    return () => {
      isCurrent = false
    }
  }, [])

  const change = (row: Row, value: string | boolean) => {
    if (row.group === OWN) return own.change(row.field.key, value)
    siblings.setSetting(row.group, row.field.key, value).then(
      // Ohne Antwort ist das Add-in weg (abgeschaltet, entfernt): Seine Gruppe verschwindet
      (found) =>
        found
          ? keep(found)
          : setGroups((known) => known.filter((group) => group.addonId !== row.group)),
      (error: unknown) => console.error('[Linus] Einstellung nicht geändert', error),
    )
  }

  const isNested = own.subgroup !== undefined
  const sections: Section[] = [
    ...own.sections.map(({ id, title }) => ({
      id,
      group: OWN,
      title,
      isNested,
      ...(own.hints?.[id] && { hint: own.hints[id] }),
    })),
    ...(own.extras ?? []).map(({ id, title, load }) => ({ id, group: OWN, title, load, isNested })),
    ...(own.quickActions
      ? [
          {
            id: QUICK_ACTIONS,
            group: OWN,
            title: quickActionsTexts.section,
            quickActions: own.quickActions,
          },
        ]
      : []),
    ...(own.about
      ? [{ id: ABOUT, group: OWN, title: aboutTexts.section, about: aboutOf(OWN, own.about) }]
      : []),
    ...groups.flatMap(({ addonId, name, sections: theirs, subgroup, quickActions }) => {
      const ask = siblings.about?.bind(siblings)
      return [
        ...theirs.map((section) => ({
          id: siblingSectionId(addonId, section.id),
          group: addonId,
          groupName: name,
          title: section.title,
          isNested: subgroup !== undefined,
          ...(siblingHint && { hint: siblingHint(addonId, name) }),
        })),
        ...(quickActions && siblings.quickActions
          ? [
              {
                id: siblingSectionId(addonId, QUICK_ACTIONS),
                group: addonId,
                groupName: name,
                title: quickActionsTexts.section,
                quickActions: siblings.quickActions,
              },
            ]
          : []),
        ...(ask
          ? [
              {
                id: siblingSectionId(addonId, ABOUT),
                group: addonId,
                groupName: name,
                title: aboutTexts.section,
                about: aboutOf(addonId, () => ask(addonId)),
              },
            ]
          : []),
      ]
    }),
  ]
  const rows: Row[] = [
    ...own.sections.flatMap((section) =>
      section.fields.map((field) => ({ id: field.key, section: section.id, group: OWN, field })),
    ),
    ...groups.flatMap(({ addonId, sections: theirs }) =>
      theirs.flatMap((section) =>
        section.fields.map((field) => ({
          id: `${slugOf(addonId)}-${field.key}`,
          section: siblingSectionId(addonId, section.id),
          group: addonId,
          field,
        })),
      ),
    ),
  ]
  const shownGroups: { id: string; name: string; subgroup?: string | undefined }[] = [
    { id: OWN, name: own.name, subgroup: own.subgroup },
    ...groups.map(({ addonId, name, subgroup }) => ({ id: addonId, name, subgroup })),
  ]
  // Verschwindet der gewählte Abschnitt (ein Feld kann andere verschwinden lassen), gilt der erste
  const section = sections.find((candidate) => candidate.id === selectedId) ?? sections[0]
  const isSearching = query.trim() !== ''
  const isOpen = (group: string) => !closed.includes(group)
  /** Was offen sein muss, damit der Abschnitt links zu sehen ist */
  const holdersOf = (candidate: Section) =>
    candidate.isNested ? [candidate.group, subgroupKey(candidate.group)] : [candidate.group]
  const reachable = sections.filter((candidate) => holdersOf(candidate).every(isOpen))

  const close = (next: string[]) => {
    setClosed(next)
    storeClosed(next)
  }
  const toggle = (group: string) =>
    close(isOpen(group) ? [...closed, group] : closed.filter((entry) => entry !== group))
  const open = (id: string | undefined) => {
    setQuery('')
    if (id !== undefined) setSelectedId(id)
  }
  /** Aus den Treffern heraus: Liegt der Abschnitt in einer eingeklappten Gruppe, klappt sie auf */
  const reveal = (id: string) => {
    const found = sections.find((candidate) => candidate.id === id)
    const holders = found ? holdersOf(found) : []
    if (!holders.every(isOpen)) close(closed.filter((entry) => !holders.includes(entry)))
    open(id)
  }

  const onTabKey = (event: KeyboardEvent) => {
    const at = reachable.findIndex((candidate) => candidate.id === section?.id)
    const target = {
      ArrowDown: (at + 1) % reachable.length,
      ArrowUp: (Math.max(at, 0) + reachable.length - 1) % reachable.length,
      Home: 0,
      End: reachable.length - 1,
    }[event.key]
    const next = target === undefined ? undefined : reachable[target]
    if (!next) return
    event.preventDefault()
    open(next.id)
    document.getElementById(`settings-tab-${next.id}`)?.focus()
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.stopPropagation()
      onClose()
      return
    }
    keepTabInside(event, root.current)
  }

  const rowView = (row: Row) => (
    <FieldRow
      key={row.id}
      row={row}
      resetLabel={texts.colorReset}
      change={(value) => change(row, value)}
    />
  )

  return (
    <div
      class={asPage ? 'lsd page' : 'scrim lsd'}
      role="presentation"
      onPointerDown={(event) => {
        if (!asPage && event.target === event.currentTarget) onClose()
      }}
    >
      <div
        class="dlg setd"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        tabIndex={-1}
        ref={root}
        onKeyDown={onKeyDown}
      >
        <div class="shead">
          <h2 id="settings-title">{texts.title}</h2>
          <button
            type="button"
            class="ib"
            data-act="close"
            aria-label={texts.close}
            title={texts.close}
            onClick={onClose}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
              <path
                d="M3.5 3.5l9 9m0-9l-9 9"
                fill="none"
                stroke="currentColor"
                stroke-width="1.6"
                stroke-linecap="round"
              />
            </svg>
          </button>
        </div>
        <div class="setb">
          <nav class="setn" aria-label={texts.title}>
            <input
              type="search"
              class="setq"
              aria-label={texts.search}
              placeholder={texts.searchShort}
              value={query}
              onInput={(event) => setQuery(event.currentTarget.value)}
            />
            <div
              class="tabs"
              role="tablist"
              aria-orientation="vertical"
              aria-label={texts.title}
              onKeyDown={onTabKey}
            >
              {shownGroups.map((group) => {
                const theirs = sections.filter((candidate) => candidate.group === group.id)
                if (theirs.length === 0) return null
                const isShown = isOpen(group.id)
                const tab = ({ id, title, isNested }: Section) => {
                  const isSelected = id === section?.id
                  return (
                    <button
                      key={id}
                      id={`settings-tab-${id}`}
                      type="button"
                      role="tab"
                      class={isNested ? 'in' : undefined}
                      aria-selected={isSelected && !isSearching}
                      aria-controls="settings-panel"
                      tabIndex={isSelected ? 0 : -1}
                      onClick={() => open(id)}
                    >
                      {title}
                    </button>
                  )
                }
                const nested = theirs.filter((candidate) => candidate.isNested)
                const subKey = subgroupKey(group.id)
                return [
                  <button
                    key={group.id}
                    type="button"
                    class="grp"
                    data-group={group.id === OWN ? OWN : slugOf(group.id)}
                    aria-expanded={isShown}
                    onClick={() => toggle(group.id)}
                  >
                    {group.name}
                  </button>,
                  isShown && nested.length > 0 && (
                    <button
                      key={subKey}
                      type="button"
                      class="subgrp"
                      aria-expanded={isOpen(subKey)}
                      onClick={() => toggle(subKey)}
                    >
                      {group.subgroup}
                    </button>
                  ),
                  ...(isShown && isOpen(subKey) ? nested : []).map(tab),
                  ...(isShown ? theirs.filter((candidate) => !candidate.isNested) : []).map(tab),
                ]
              })}
            </div>
          </nav>
          <div
            id="settings-panel"
            class="tabp"
            role="tabpanel"
            aria-labelledby={isSearching || !section ? undefined : `settings-tab-${section.id}`}
            aria-label={isSearching ? texts.search : undefined}
          >
            {isSearching ? (
              <Found
                rows={rows}
                sections={sections}
                query={query}
                texts={texts}
                rowView={rowView}
                onOpen={reveal}
              />
            ) : section?.about ? (
              <AboutSection
                key={section.id}
                load={section.about}
                texts={aboutTexts}
                openLink={openLink}
              />
            ) : section?.quickActions ? (
              <QuickActionsSection
                key={section.id}
                access={section.quickActions}
                texts={quickActionsTexts}
              />
            ) : section?.load ? (
              <LazyTab key={section.id} load={section.load} texts={texts} />
            ) : section ? (
              <>
                {rows.filter((row) => row.section === section.id).map(rowView)}
                {section.hint && <p class="hint">{section.hint}</p>}
              </>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  )
}

interface FoundProps {
  rows: Row[]
  sections: Section[]
  query: string
  texts: SettingsTexts
  rowView(row: Row): preact.JSX.Element
  onOpen(sectionId: string): void
}

/** Die Treffer der Suche: Zeilen je Abschnitt, die besten zuoberst; dazu Abschnitte ohne Zeilen */
function Found({ rows, sections, query, texts, rowView, onOpen }: FoundProps) {
  const sectionOf = (id: string) => sections.find((section) => section.id === id)
  const found = sortedByRank(rows, query, (row) => [
    row.field.label,
    headingOf(sectionOf(row.section)),
    ...keywordsOf(row.field),
  ])
  // Die Abschnitte in der Reihenfolge ihres besten Treffers
  const hit = [...new Set(found.map((row) => row.section))]
  const whole = sections.filter(
    (section) =>
      (section.load || section.about || section.quickActions) &&
      rankQuery([section.title], query) > 0,
  )
  if (found.length === 0 && whole.length === 0) return <p class="hint">{texts.searchNone}</p>
  return (
    <SearchContext.Provider value={query}>
      {hit.map((sectionId) => (
        <section key={sectionId} class="fnd">
          <h3>
            <Marked text={headingOf(sectionOf(sectionId))} />
          </h3>
          {found.filter((row) => row.section === sectionId).map(rowView)}
        </section>
      ))}
      {whole.map((section) => (
        <div key={section.id} class="row whole">
          <span>
            <Marked text={headingOf(section)} />
          </span>
          <button
            type="button"
            class="btn"
            data-open={section.id}
            onClick={() => onOpen(section.id)}
          >
            {texts.searchOpen}
          </button>
        </div>
      ))}
    </SearchContext.Provider>
  )
}
