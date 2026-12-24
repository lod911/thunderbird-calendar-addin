// Der Dialog «Einstellungen» mit seinen Laschen (V62, V69). Nur «Allgemein» gehört zum Start des
// Tabs; «Change-Log», «3rd-Party Libraries» und «Über» werden erst beim Öffnen geholt.
import type { ComponentType, TargetedKeyboardEvent } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { t } from '../app-context'
import { useDialog } from '../feedback/use-dialog'
import { Icon } from '../icons'
import { GeneralTab } from './GeneralTab'

interface Tab {
  id: string
  label: string
  load?: () => Promise<{ default: ComponentType }>
}

const TABS: readonly Tab[] = [
  { id: 'general', label: 'settingsTabGeneral' },
  { id: 'changelog', label: 'settingsTabChangelog', load: () => import('./ChangelogTab') },
  { id: 'libraries', label: 'settingsTabLibraries', load: () => import('./LibrariesTab') },
  { id: 'about', label: 'settingsTabAbout', load: () => import('./AboutTab') },
]

export function SettingsDialog({ onClose }: { onClose(): void }) {
  const root = useRef<HTMLDivElement>(null)
  const onDialogKey = useDialog(root, onClose)
  const [selected, setSelected] = useState(0)
  const onTabKey = (event: TargetedKeyboardEvent<HTMLDivElement>) => {
    const target = {
      ArrowRight: (selected + 1) % TABS.length,
      ArrowLeft: (selected + TABS.length - 1) % TABS.length,
      Home: 0,
      End: TABS.length - 1,
    }[event.key]
    if (target === undefined) return
    event.preventDefault()
    setSelected(target)
    event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')[target]?.focus()
  }
  const tab = TABS[selected] as Tab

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
        <div class="tabs" role="tablist" aria-label={t('settingsTitle')} onKeyDown={onTabKey}>
          {TABS.map(({ id, label }, index) => (
            <button
              key={id}
              id={`settings-tab-${id}`}
              type="button"
              role="tab"
              aria-selected={index === selected}
              aria-controls="settings-panel"
              tabIndex={index === selected ? 0 : -1}
              onClick={() => setSelected(index)}
            >
              {t(label)}
            </button>
          ))}
        </div>
        <div
          id="settings-panel"
          class="tabp"
          role="tabpanel"
          aria-labelledby={`settings-tab-${tab.id}`}
        >
          {tab.load ? <LazyTab key={tab.id} load={tab.load} /> : <GeneralTab />}
        </div>
      </div>
    </div>
  )
}

function LazyTab({ load }: { load: NonNullable<Tab['load']> }) {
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
