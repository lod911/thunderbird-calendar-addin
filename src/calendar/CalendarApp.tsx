import type { ComponentChildren } from 'preact'
import { useMemo, useState } from 'preact/hooks'
import { AREAS, type Area, type Settings } from '../core/settings/settings'
import type { CalendarStore } from '../core/store/calendar-store'
import { ActionsProvider } from './actions'
import { AppContext, type AppServices, t, useApp, useStoreVersion } from './app-context'
import { Icon } from './icons'
import { ItemPanel } from './panel/ItemPanel'
import { PanelProvider, usePanel } from './panel/panel-context'
import { PlanArea } from './plan/PlanArea'
import { useToolbarFit } from './toolbar-fit'
import './calendar.css'

const AREA_LABELS: Record<Area, string> = {
  plan: 'areaPlan',
  findTime: 'areaFindTime',
  today: 'areaToday',
}

interface Props {
  store: CalendarStore
  settings: Settings
  onSettingsChange(settings: Settings): void
  now?: () => number
}

export interface ToolbarProps {
  area: Area
  onArea(area: Area): void
  /** Das Eigene des Bereichs, zwischen der Wahl des Bereichs und den Knöpfen rechts */
  children?: ComponentChildren
}

export function Toolbar({ area, onArea, children }: ToolbarProps) {
  const { settings, updateSettings } = useApp()
  const panel = usePanel()
  const header = useToolbarFit()
  return (
    <header ref={header} class="tb">
      <button
        type="button"
        class="ib"
        data-act="side"
        aria-label={t('sidebarToggle')}
        title={t('sidebarToggleShort')}
        aria-pressed={settings.sidebarShown}
        onClick={() => updateSettings({ sidebarShown: !settings.sidebarShown })}
      >
        <Icon name="side" />
      </button>
      <button
        type="button"
        class="btn pri"
        data-act="new-event"
        title={t('toolbarNewEventHint')}
        onClick={() => panel.openNew('event')}
      >
        <Icon name="plus" />
        {t('toolbarNewEvent')}
      </button>
      <button
        type="button"
        class="btn"
        data-act="new-task"
        title={t('toolbarNewTaskHint')}
        onClick={() => panel.openNew('task')}
      >
        <Icon name="task" />
        {t('toolbarNewTask')}
      </button>
      {/* biome-ignore lint/a11y/useSemanticElements: Knopfgruppe, kein Formular */}
      <div class="seg" role="group" aria-label={t('areaGroupLabel')}>
        {AREAS.map((candidate) => (
          <button
            key={candidate}
            type="button"
            aria-pressed={candidate === area}
            onClick={() => onArea(candidate)}
          >
            {t(AREA_LABELS[candidate])}
          </button>
        ))}
      </div>
      {/* Der Bereich «Heute» und der Knopf «Heute» zum Springen stehen nicht direkt nebeneinander */}
      {children && <span class="tbsep" aria-hidden="true" />}
      {children}
    </header>
  )
}

export function CalendarApp({ store, settings, onSettingsChange, now = Date.now }: Props) {
  const [area, setArea] = useState(settings.startArea)
  useStoreVersion(store)
  const services = useMemo<AppServices>(
    () => ({
      store,
      settings,
      updateSettings: (changes) => onSettingsChange({ ...settings, ...changes }),
      now,
    }),
    [store, settings, onSettingsChange, now],
  )
  return (
    <AppContext.Provider value={services}>
      <ActionsProvider>
        <PanelProvider>
          <main class="area" data-area={area}>
            {area === 'plan' ? (
              <PlanArea area={area} onArea={setArea} />
            ) : (
              <>
                <Toolbar area={area} onArea={setArea} />
                <div class="body">
                  <p class="emp">{t('areaEmpty')}</p>
                  <ItemPanel filter={(items) => items} />
                </div>
              </>
            )}
          </main>
        </PanelProvider>
      </ActionsProvider>
    </AppContext.Provider>
  )
}
