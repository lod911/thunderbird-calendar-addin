// Der Dialog «Einstellungen» (V37, V62, V69): links Suchfeld und Abschnitte, rechts der gewählte
// Abschnitt oder die Treffer der Suche. «Change-Log», «3rd-Party Libraries» und «Über» werden
// erst beim Öffnen geholt.
import type { ComponentType, TargetedKeyboardEvent } from 'preact'
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { rankQuery, sortedByRank } from '../../core/search/fuzzy'
import { t, useApp } from '../app-context'
import { useDialog } from '../feedback/use-dialog'
import { Icon } from '../icons'
import { type SectionId, type SettingsRow, settingsRows } from './rows'

interface Section {
  id: string
  label: string
  /** Steht unter den Zeilen des Abschnitts */
  hint?: string
  load?: () => Promise<{ default: ComponentType }>
}

const SECTIONS: readonly Section[] = [
  { id: 'general' satisfies SectionId, label: 'settingsTabGeneral' },
  { id: 'views' satisfies SectionId, label: 'settingsTabViews' },
  { id: 'newItems' satisfies SectionId, label: 'settingsTabNewItems', hint: 'settingsHint' },
  { id: 'findTime' satisfies SectionId, label: 'areaFindTime' },
  { id: 'mail' satisfies SectionId, label: 'settingsTabMail' },
  { id: 'changelog', label: 'settingsTabChangelog', load: () => import('./ChangelogTab') },
  { id: 'libraries', label: 'settingsTabLibraries', load: () => import('./LibrariesTab') },
  { id: 'about', label: 'settingsTabAbout', load: () => import('./AboutTab') },
]

const labelOf = (sectionId: string): string =>
  t(SECTIONS.find((section) => section.id === sectionId)?.label ?? '')

export function SettingsDialog({ onClose }: { onClose(): void }) {
  const { now } = useApp()
  const root = useRef<HTMLDivElement>(null)
  const onDialogKey = useDialog(root, onClose)
  const [selected, setSelected] = useState(0)
  const [query, setQuery] = useState('')
  // Einmal je Öffnen: Sonst wären die Zeilen bei jeder Änderung neue Bausteine und verlören den Fokus
  const rows = useMemo(() => settingsRows(t, (now ?? Date.now)()), [])
  const open = (index: number) => {
    setQuery('')
    setSelected(index)
  }
  const onTabKey = (event: TargetedKeyboardEvent<HTMLDivElement>) => {
    const target = {
      ArrowDown: (selected + 1) % SECTIONS.length,
      ArrowUp: (selected + SECTIONS.length - 1) % SECTIONS.length,
      Home: 0,
      End: SECTIONS.length - 1,
    }[event.key]
    if (target === undefined) return
    event.preventDefault()
    open(target)
    event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')[target]?.focus()
  }
  const section = SECTIONS[selected] as Section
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
            <div class="grp" id="settings-group-calendar">
              {t('settingsGroupCalendar')}
            </div>
            <div
              class="tabs"
              role="tablist"
              aria-orientation="vertical"
              aria-labelledby="settings-group-calendar"
              onKeyDown={onTabKey}
            >
              {SECTIONS.map(({ id, label }, index) => {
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
                    {t(label)}
                  </button>
                )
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
            {isSearching ? (
              <Found
                rows={rows}
                query={query}
                onOpen={(id) => open(SECTIONS.findIndex((candidate) => candidate.id === id))}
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
                {section.hint && <p class="hint">{t(section.hint)}</p>}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

interface FoundProps {
  rows: SettingsRow[]
  query: string
  onOpen(sectionId: string): void
}

/** Die Treffer der Suche: Zeilen je Abschnitt, die besten zuoberst; dazu Abschnitte ohne Zeilen */
function Found({ rows, query, onOpen }: FoundProps) {
  const found = sortedByRank(rows, query, (row) => [
    row.title,
    labelOf(row.section),
    ...row.keywords,
  ])
  // Die Abschnitte in der Reihenfolge ihres besten Treffers
  const sections = [...new Set(found.map((row) => row.section))]
  const whole = SECTIONS.filter(
    (section) => section.load && rankQuery([t(section.label)], query) > 0,
  )
  if (found.length === 0 && whole.length === 0) return <p class="hint">{t('settingsSearchNone')}</p>
  return (
    <>
      {sections.map((sectionId) => (
        <section key={sectionId} class="fnd">
          <h3>{labelOf(sectionId)}</h3>
          {found
            .filter((row) => row.section === sectionId)
            .map((row) => (
              <row.View key={row.id} />
            ))}
        </section>
      ))}
      {whole.map((section) => (
        <div key={section.id} class="row whole">
          <span>{t(section.label)}</span>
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
    </>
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
