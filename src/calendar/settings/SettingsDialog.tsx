// Der Dialog «Einstellungen» (V37, V62, V69): links Suchfeld und Abschnitte, rechts der gewählte
// Abschnitt oder die Treffer der Suche. «Change-Log», «3rd-Party Libraries» und «Über» werden
// erst beim Öffnen geholt. Jedes andere Linus-Add-in, das installiert ist und seine Einstellungen
// beschreibt, steht als eigene Gruppe darunter (K8.8, K12.3).
import type { ComponentType, TargetedKeyboardEvent } from 'preact'
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { rankQuery, sortedByRank } from '../../core/search/fuzzy'
import { LINUS_MAIL_ID, SIBLINGS, type SiblingSettings } from '../../core/settings/conversation'
import { t, useApp } from '../app-context'
import { useDialog } from '../feedback/use-dialog'
import { Icon } from '../icons'
import { Marked, SearchProvider } from './Marked'
import { type SectionId, type SettingsRow, settingsRows } from './rows'
import { SiblingSettingsContext, siblingRows, siblingSectionId } from './sibling-rows'

/** Die eigene Gruppe; die anderen heissen wie die Kennung ihres Add-ins */
const OWN_GROUP = 'calendar'

interface Section {
  id: string
  group: string
  /** Nur bei einem anderen Add-in: sein Name, für die Treffer der Suche */
  groupName?: string
  title: string
  /** Steht unter den Zeilen des Abschnitts */
  hint?: string
  load?: () => Promise<{ default: ComponentType }>
}

const ownSections = (): Section[] => [
  { id: 'general' satisfies SectionId, group: OWN_GROUP, title: t('settingsTabGeneral') },
  { id: 'views' satisfies SectionId, group: OWN_GROUP, title: t('settingsTabViews') },
  {
    id: 'newItems' satisfies SectionId,
    group: OWN_GROUP,
    title: t('settingsTabNewItems'),
    hint: t('settingsHint'),
  },
  { id: 'findTime' satisfies SectionId, group: OWN_GROUP, title: t('areaFindTime') },
  { id: 'mail' satisfies SectionId, group: OWN_GROUP, title: t('settingsTabMail') },
  {
    id: 'changelog',
    group: OWN_GROUP,
    title: t('settingsTabChangelog'),
    load: () => import('./ChangelogTab'),
  },
  {
    id: 'libraries',
    group: OWN_GROUP,
    title: t('settingsTabLibraries'),
    load: () => import('./LibrariesTab'),
  },
  {
    id: 'about',
    group: OWN_GROUP,
    title: t('settingsTabAbout'),
    load: () => import('./AboutTab'),
  },
]

const siblingSections = (groups: SiblingSettings[]): Section[] =>
  groups.flatMap(({ addonId, name, sections }) =>
    sections.map((section) => ({
      id: siblingSectionId(addonId, section.id),
      group: addonId,
      groupName: name,
      title: section.title,
      // Linus-Mail kann seine Einstellungen auf einen anderen Computer übertragen; der Satz sagt, wo
      hint: addonId === LINUS_MAIL_ID ? t('settingsMailHint') : t('settingsSiblingHint', name),
    })),
  )

/** Die Add-ins in ihrer festen Reihenfolge, gleich in welcher sie geantwortet haben */
const inOrder = (groups: SiblingSettings[]): SiblingSettings[] =>
  SIBLINGS.flatMap(({ id }) => groups.filter((group) => group.addonId === id))

/** In den Treffern der Suche: Abschnitte eines anderen Add-ins nennen ihre Gruppe */
const headingOf = (section: Section | undefined): string =>
  section?.groupName ? `${section.groupName} · ${section.title}` : (section?.title ?? '')

export function SettingsDialog({ onClose }: { onClose(): void }) {
  const { now, siblings } = useApp()
  const root = useRef<HTMLDivElement>(null)
  const onDialogKey = useDialog(root, onClose)
  // Nach Kennung, nicht nach Platz: Eine späte Antwort schiebt ihre Abschnitte dazwischen
  const [selectedId, setSelectedId] = useState<string>('general' satisfies SectionId)
  const [query, setQuery] = useState('')
  const [groups, setGroups] = useState<SiblingSettings[]>([])
  const keep = (found: SiblingSettings) =>
    setGroups((known) =>
      inOrder([...known.filter((group) => group.addonId !== found.addonId), found]),
    )
  useEffect(() => {
    let isCurrent = true
    // Jedes für sich: Ein Add-in, das fehlt oder nicht antwortet, hält die anderen nicht auf
    for (const { id, name } of SIBLINGS) {
      siblings.settings(id).then(
        (found) => isCurrent && found && keep(found),
        (error: unknown) => console.error(`[Linus-Kalender] ${name} nicht gefragt`, error),
      )
    }
    return () => {
      isCurrent = false
    }
  }, [])
  const changeSibling = (addonId: string, key: string, value: string | boolean) => {
    siblings.setSetting(addonId, key, value).then(
      (found) => found && keep(found),
      (error: unknown) => console.error('[Linus-Kalender] Einstellung nicht geändert', error),
    )
  }
  // Einmal je Öffnen: Sonst wären die Zeilen bei jeder Änderung neue Bausteine und verlören den Fokus
  const ownRows = useMemo(() => settingsRows(t, (now ?? Date.now)()), [])
  const rows = [...ownRows, ...siblingRows(groups)]
  const sections = [...ownSections(), ...siblingSections(groups)]
  const shownGroups = [
    { id: OWN_GROUP, name: t('settingsGroupCalendar') },
    ...groups.map(({ addonId, name }) => ({ id: addonId, name })),
  ]
  // Verschwindet der gewählte Abschnitt (ein Feld kann andere verschwinden lassen), gilt der erste
  const selected = Math.max(
    0,
    sections.findIndex((candidate) => candidate.id === selectedId),
  )
  const open = (index: number) => {
    setQuery('')
    setSelectedId(sections[index]?.id ?? ('general' satisfies SectionId))
  }
  const onTabKey = (event: TargetedKeyboardEvent<HTMLDivElement>) => {
    const target = {
      ArrowDown: (selected + 1) % sections.length,
      ArrowUp: (selected + sections.length - 1) % sections.length,
      Home: 0,
      End: sections.length - 1,
    }[event.key]
    if (target === undefined) return
    event.preventDefault()
    open(target)
    event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')[target]?.focus()
  }
  const section = sections[selected] as Section
  const isSearching = query.trim() !== ''

  return (
    <div
      class="scrim"
      role="presentation"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        class="dlg setd"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        tabIndex={-1}
        ref={root}
        onKeyDown={onDialogKey}
      >
        <div class="shead">
          <h2 id="settings-title">{t('settingsTitle')}</h2>
          <button
            type="button"
            class="ib"
            data-act="close"
            aria-label={t('buttonClose')}
            title={t('buttonClose')}
            onClick={onClose}
          >
            <Icon name="x" />
          </button>
        </div>
        <div class="setb">
          <nav class="setn" aria-label={t('settingsTitle')}>
            <input
              type="search"
              class="setq"
              aria-label={t('settingsSearch')}
              placeholder={t('settingsSearchShort')}
              value={query}
              onInput={(event) => setQuery(event.currentTarget.value)}
            />
            <div
              class="tabs"
              role="tablist"
              aria-orientation="vertical"
              aria-label={t('settingsTitle')}
              onKeyDown={onTabKey}
            >
              {shownGroups.map((group) => {
                const own = sections.filter((candidate) => candidate.group === group.id)
                if (own.length === 0) return null
                return [
                  <div key={group.id} class="grp" role="presentation">
                    {group.name}
                  </div>,
                  ...own.map(({ id, title }) => {
                    const index = sections.findIndex((candidate) => candidate.id === id)
                    const isSelected = index === selected && !isSearching
                    return (
                      <button
                        key={id}
                        id={`settings-tab-${id}`}
                        type="button"
                        role="tab"
                        aria-selected={isSelected}
                        aria-controls="settings-panel"
                        tabIndex={index === selected ? 0 : -1}
                        onClick={() => open(index)}
                      >
                        {title}
                      </button>
                    )
                  }),
                ]
              })}
            </div>
          </nav>
          <div
            id="settings-panel"
            class="tabp"
            role="tabpanel"
            aria-labelledby={isSearching ? undefined : `settings-tab-${section.id}`}
            aria-label={isSearching ? t('settingsSearch') : undefined}
          >
            <SiblingSettingsContext.Provider value={{ groups, change: changeSibling }}>
              {isSearching ? (
                <Found
                  rows={rows}
                  sections={sections}
                  query={query}
                  onOpen={(id) => open(sections.findIndex((candidate) => candidate.id === id))}
                />
              ) : section.load ? (
                <LazyTab key={section.id} load={section.load} />
              ) : (
                <>
                  {rows
                    .filter((row) => row.section === section.id)
                    .map((row) => (
                      <row.View key={row.id} />
                    ))}
                  {section.hint && <p class="hint">{section.hint}</p>}
                </>
              )}
            </SiblingSettingsContext.Provider>
          </div>
        </div>
      </div>
    </div>
  )
}

interface FoundProps {
  rows: SettingsRow[]
  sections: Section[]
  query: string
  onOpen(sectionId: string): void
}

/** Die Treffer der Suche: Zeilen je Abschnitt, die besten zuoberst; dazu Abschnitte ohne Zeilen */
function Found({ rows, sections, query, onOpen }: FoundProps) {
  const sectionOf = (id: string) => sections.find((section) => section.id === id)
  const found = sortedByRank(rows, query, (row) => [
    row.title,
    headingOf(sectionOf(row.section)),
    ...row.keywords,
  ])
  // Die Abschnitte in der Reihenfolge ihres besten Treffers
  const hit = [...new Set(found.map((row) => row.section))]
  const whole = sections.filter((section) => section.load && rankQuery([section.title], query) > 0)
  if (found.length === 0 && whole.length === 0) return <p class="hint">{t('settingsSearchNone')}</p>
  return (
    <SearchProvider value={query}>
      {hit.map((sectionId) => (
        <section key={sectionId} class="fnd">
          <h3>
            <Marked text={headingOf(sectionOf(sectionId))} />
          </h3>
          {found
            .filter((row) => row.section === sectionId)
            .map((row) => (
              <row.View key={row.id} />
            ))}
        </section>
      ))}
      {whole.map((section) => (
        <div key={section.id} class="row whole">
          <span>
            <Marked text={section.title} />
          </span>
          <button
            type="button"
            class="btn"
            data-open={section.id}
            onClick={() => onOpen(section.id)}
          >
            {t('settingsSearchOpen')}
          </button>
        </div>
      ))}
    </SearchProvider>
  )
}

function LazyTab({ load }: { load: NonNullable<Section['load']> }) {
  const [loaded, setLoaded] = useState<{ View: ComponentType } | 'loading' | 'failed'>('loading')
  useEffect(() => {
    let isCurrent = true
    load().then(
      (module) => isCurrent && setLoaded({ View: module.default }),
      (error: unknown) => {
        console.error('[Linus-Kalender] Lasche nicht geladen', error)
        if (isCurrent) setLoaded('failed')
      },
    )
    return () => {
      isCurrent = false
    }
  }, [load])
  if (loaded === 'loading') return <p class="hint">{t('settingsLoading')}</p>
  if (loaded === 'failed') return <p class="hint">{t('settingsLoadFailed')}</p>
  return <loaded.View />
}
