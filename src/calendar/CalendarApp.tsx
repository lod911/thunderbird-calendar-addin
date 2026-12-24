import type { ComponentChildren } from 'preact'
import { useEffect, useMemo, useState } from 'preact/hooks'
import type { FindRequest, ReplyTarget } from '../core/find-time/request'
import { nearestDuration } from '../core/find-time/slots'
import { AREAS, type Area, FIND_TIME_DURATIONS, type Settings } from '../core/settings/settings'
import type { CalendarStore } from '../core/store/calendar-store'
import { startOfWeek } from '../core/time/week'
import { ActionsProvider } from './actions'
import {
  type AboutServices,
  AppContext,
  type AppServices,
  AreaContext,
  type AreaServices,
  type MailServices,
  type MailWindowServices,
  type ShowRequest,
  t,
  useApp,
  useStoreVersion,
} from './app-context'
import { FindArea, type FindState } from './find/FindArea'
import { Icon } from './icons'
import { PanelProvider, usePanel } from './panel/panel-context'
import { PlanArea } from './plan/PlanArea'
import { SettingsDialog } from './settings/SettingsDialog'
import { TodayArea } from './today/TodayArea'
import { useToolbarFit } from './toolbar-fit'
import './calendar.css'

const AREA_LABELS: Record<Area, string> = {
  plan: 'areaPlan',
  findTime: 'areaFindTime',
  today: 'areaToday',
}

export interface ShellProps {
  store: CalendarStore
  settings: Settings
  onSettingsChange(settings: Settings): void
  about: AboutServices
  mail: MailServices
  now?: () => number
}

interface Props extends ShellProps {
  /** Ein Eintrag, den das Fenster bei der Mail im Kalender zeigen will */
  shown?: ShowRequest | null
  /** «Andere Zeit vorschlagen» aus einer Einladung (V155) */
  findRequest?: FindRequest | null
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
  const [isSettingsShown, setSettingsShown] = useState(false)
  return (
    <>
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
          data-shrink="4"
          aria-label={t('toolbarNewEvent')}
          title={t('toolbarNewEventHint')}
          onClick={() => panel.openNew('event')}
        >
          <Icon name="plus" />
          <span class="lbl">{t('toolbarNewEvent')}</span>
        </button>
        <button
          type="button"
          class="btn"
          data-act="new-task"
          data-shrink="4"
          aria-label={t('toolbarNewTask')}
          title={t('toolbarNewTaskHint')}
          onClick={() => panel.openNew('task')}
        >
          <Icon name="task" />
          <span class="lbl">{t('toolbarNewTask')}</span>
        </button>
        {/* biome-ignore lint/a11y/useSemanticElements: Knopfgruppe, kein Formular */}
        <div class="seg" role="group" aria-label={t('areaGroupLabel')}>
          {AREAS.map((candidate) => (
            <button
              key={candidate}
              type="button"
              data-area={candidate}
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
        <span class="sp" />
        <button
          type="button"
          class="ib"
          data-act="settings"
          aria-label={t('settingsTitle')}
          title={t('settingsTitle')}
          aria-haspopup="dialog"
          onClick={() => setSettingsShown(true)}
        >
          <Icon name="gear" />
        </button>
      </header>
      {isSettingsShown && <SettingsDialog onClose={() => setSettingsShown(false)} />}
    </>
  )
}

/** Speicher, Einstellungen, Meldungen und das seitliche Feld: für den Tab und das Fenster bei der Mail */
export function AppShell({
  store,
  settings,
  onSettingsChange,
  about,
  mail,
  mailWindow = null,
  now = Date.now,
  children,
}: ShellProps & { mailWindow?: MailWindowServices | null; children: ComponentChildren }) {
  const services = useMemo<AppServices>(
    () => ({
      store,
      settings,
      updateSettings: (changes) => onSettingsChange({ ...settings, ...changes }),
      now,
      about,
      mail,
      mailWindow,
    }),
    [store, settings, onSettingsChange, now, about, mail, mailWindow],
  )
  return (
    <AppContext.Provider value={services}>
      <ActionsProvider>
        <PanelProvider>{children}</PanelProvider>
      </ActionsProvider>
    </AppContext.Provider>
  )
}

export function CalendarApp({ shown = null, findRequest = null, ...shell }: Props) {
  const [area, setArea] = useState(shell.settings.startArea)
  // Zeichnet alles neu, sobald sich im Speicher etwas ändert
  useStoreVersion(shell.store)
  // «Im Kalender zeigen» führt in den Bereich Planen, «Öffnen» der Erinnerung auch nach Heute
  const [target, setTarget] = useState<ShowRequest | null>(null)
  /** Ein Tag aus der Monatsleiste des Bereichs Heute: Der Bereich Planen beginnt dort */
  const [startDayMs, setStartDayMs] = useState<number | null>(null)
  // Woche, Dauer und Vorschläge von «Zeit finden» bleiben, solange der Tab offen ist
  const [find, setFind] = useState<FindState>(() => ({
    weekMs: startOfWeek((shell.now ?? Date.now)()),
    durationMinutes: shell.settings.findTimeDuration,
    slots: [],
    reply: null,
  }))
  useEffect(() => {
    if (!shown) return
    setArea(shown.area)
    setTarget(shown)
  }, [shown])
  // Wer den Bereich selbst wechselt, will nicht mehr zum gezeigten Eintrag springen
  const changeArea = (next: Area) => {
    setTarget(null)
    setStartDayMs(null)
    setArea(next)
  }
  // Die Vorschläge bleiben; Woche, Dauer und Bezug richten sich nach dem, was hergeführt hat
  const openFind = (
    startMs: number | null,
    durationMinutes: number | null,
    reply: ReplyTarget | null,
  ) => {
    setFind((current) => ({
      ...current,
      weekMs: startOfWeek(startMs ?? (shell.now ?? Date.now)()),
      durationMinutes: nearestDuration(
        durationMinutes,
        FIND_TIME_DURATIONS,
        shell.settings.findTimeDuration,
      ),
      reply,
    }))
    changeArea('findTime')
  }
  // Nur ein neuer Wunsch führt hin
  useEffect(() => {
    if (findRequest) openFind(findRequest.startMs, findRequest.durationMinutes, findRequest.reply)
  }, [findRequest])
  const areas: AreaServices = {
    findTime: (startMs, durationMinutes) => openFind(startMs, durationMinutes, null),
  }
  return (
    <AreaContext.Provider value={areas}>
      <AppShell {...shell}>
        <main class="area" data-area={area}>
          {area === 'plan' ? (
            <PlanArea area={area} onArea={changeArea} shown={target} startDayMs={startDayMs} />
          ) : area === 'today' ? (
            <TodayArea
              area={area}
              onArea={changeArea}
              shown={target}
              onGoto={(dayMs) => {
                setTarget(null)
                setStartDayMs(dayMs)
                setArea('plan')
              }}
            />
          ) : (
            <FindArea area={area} onArea={changeArea} state={find} onState={setFind} />
          )}
        </main>
      </AppShell>
    </AreaContext.Provider>
  )
}
