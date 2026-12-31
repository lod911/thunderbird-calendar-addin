import type { ComponentChildren } from 'preact'
import { useEffect, useMemo, useState } from 'preact/hooks'
import type { SetupCommand } from '../core/calendar/setup-menu'
import type { Item } from '../core/calendar/types'
import type { CommandRun, CommandTarget, LinusTab } from '../core/commands/commands'
import type { TabCommand, TabCommandRun } from '../core/commands/request'
import type { EditorTarget, FindRequest, ReplyTarget } from '../core/find-time/request'
import { nearestDuration } from '../core/find-time/slots'
import { viewAt } from '../core/find-time/view'
import type { OtherTabServices } from '../core/panel/other-tab'
import {
  AREAS,
  type Area,
  FIND_TIME_DURATIONS,
  type Settings,
  todayInk,
} from '../core/settings/settings'
import type { CalendarStore } from '../core/store/calendar-store'
import type { TakeoverState } from '../core/takeover/state'
import { ActionsProvider } from './actions'
import {
  type AboutServices,
  AppContext,
  type AppServices,
  AreaContext,
  type AreaServices,
  type MailServices,
  type MailWindowServices,
  type PlaceServices,
  type ShowRequest,
  type SiblingServices,
  t,
  useApp,
  useAreas,
  useStoreVersion,
} from './app-context'
import { CommandMenu } from './commands/CommandMenu'
import { useCommandsShortcut } from './commands/shortcut'
import { useSiblingCommand } from './commands/sibling-command'
import { FindArea, type FindState } from './find/FindArea'
import { Icon } from './icons'
import { MovedNotice } from './linked/MovedNotice'
import { useItemCommand } from './menu/item-command'
import { PanelProvider, usePanel } from './panel/panel-context'
import { PlanArea } from './plan/PlanArea'
import { SettingsDialog } from './settings/SettingsDialog'
import { useSetup } from './setup'
import { TakeoverNotes } from './TakeoverNotes'
import { TodayArea } from './today/TodayArea'
import { useToolbarFit } from './toolbar-fit'
import './calendar.css'

/** Der Bereich heisst «Heute»; der Knopf daneben, der zum heutigen Tag springt, heisst «Heute anzeigen» */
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
  siblings: SiblingServices
  /** Vorschläge für das Feld «Ort» (K10.4); ohne das schlägt es nichts vor */
  places?: PlaceServices
  now?: () => number
  /** Ob die Übernahme von Thunderbirds Kalender gilt; `null`: noch nicht entschieden */
  takeover?: TakeoverState | null
  /** Öffnet Thunderbirds eigenes Fenster zum Einrichten der Kalender (V177) */
  setUp?: (command: SetupCommand) => Promise<number | null>
  /** Holt den Kalender-Tab oder den Tab «Linus-Aufgaben» nach vorn */
  openTab?: (tab: LinusTab) => void
  /** Nur in den Laschen «Linus-Kalender» und «Linus-Aufgaben»: das Gespräch mit der anderen */
  otherTab?: OtherTabServices
}

interface Props extends ShellProps {
  /** Ein Eintrag, den das Fenster bei der Mail im Kalender zeigen will */
  shown?: ShowRequest | null
  /** «Andere Zeit vorschlagen» aus einer Einladung (V155) */
  findRequest?: FindRequest | null
  /** Ein Befehl aus dem Mail-Tab, oder das Kürzel, ausserhalb der Seite gedrückt (V166, V168) */
  command?: TabCommand | null
}

export interface ToolbarProps {
  area: Area
  onArea(area: Area): void
  /** Das Eigene des Bereichs, zwischen der Wahl des Bereichs und den Knöpfen rechts */
  children?: ComponentChildren
  /** Der im Bereich gewählte Eintrag: Auf ihn wirkt das Befehlsmenü (V167) */
  selected?: Item | null
  /** Rechts, vor «Befehle» und den Einstellungen: der Knopf für die Aufgabenliste (K8.4) */
  end?: ComponentChildren
}

export function Toolbar({ area, onArea, children, selected = null, end }: ToolbarProps) {
  const { settings, updateSettings, store, openTab } = useApp()
  const panel = usePanel()
  const header = useToolbarFit()
  const [isSettingsShown, setSettingsShown] = useState(false)
  const [isCommandsShown, setCommandsShown] = useState(false)
  const itemCommands = useItemCommand((item) => panel.openItem(item))
  const setUp = useSetup()
  const runSibling = useSiblingCommand()

  useCommandsShortcut(() => setCommandsShown(true))

  // Der Eintrag im offenen Feld geht vor; gelesen wird er frisch aus dem Bestand
  const shown = panel.state?.draft.item ?? selected
  const current = shown ? (store.find(shown) ?? null) : null
  const target: CommandTarget = current ? { kind: 'item', item: current } : { kind: 'none' }
  function runCommand(run: CommandRun): void {
    // Erst schliessen: Der Fokus geht zurück, bevor der Befehl ihn etwa ins Feld setzt
    setCommandsShown(false)
    if (run.kind === 'new') panel.openNew(run.type)
    else if (run.kind === 'area') onArea(run.area)
    else if (run.kind === 'settings') setSettingsShown(true)
    else if (run.kind === 'sync') setUp?.({ id: 'refresh' })
    else if (run.kind === 'openTab') openTab?.(run.tab)
    else if (run.kind === 'sibling' || run.kind === 'quickAction') runSibling(run)
    else if (current && run.kind === 'item') itemCommands.run(current, run.command)
    else if (current && run.kind === 'moveCalendar') itemCommands.moveTo(current, run.calendarId)
  }

  // Ein Befehl von aussen: aus dem Mail-Tab, oder das Kürzel traf nicht die Seite
  const areas = useAreas()
  const pending = areas?.command ?? null
  useEffect(() => {
    if (!pending) return
    areas?.commandTaken()
    if (pending.kind === 'open') setCommandsShown(true)
    else if (pending.kind === 'tasks') {
      // Statt Thunderbirds Aufgaben-Tab: Planen mit der Aufgabenliste (V180)
      onArea('plan')
      // Erst nach dem Zeichnen: Geänderte Einstellungen zeichnen alles neu
      if (!settings.taskListShown) queueMicrotask(() => updateSettings({ taskListShown: true }))
    } else runCommand(pending)
  }, [pending])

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
        {end}
        <button
          type="button"
          class="btn"
          data-act="commands"
          data-shrink="1"
          aria-label={t('commandsTitle')}
          title={t('commandsHint')}
          aria-haspopup="dialog"
          onClick={() => setCommandsShown(true)}
        >
          <Icon name="cmd" />
          <span class="lbl">{t('commandsTitle')}</span>
        </button>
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
      {isCommandsShown && (
        <CommandMenu target={target} onRun={runCommand} onClose={() => setCommandsShown(false)} />
      )}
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
  siblings,
  places,
  mailWindow = null,
  now = Date.now,
  takeover = null,
  setUp,
  openTab,
  otherTab,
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
      siblings,
      places: places ?? null,
      mailWindow,
      takeover,
      setUp: setUp ?? null,
      openTab: openTab ?? null,
      otherTab: otherTab ?? null,
    }),
    [
      store,
      settings,
      onSettingsChange,
      now,
      about,
      mail,
      siblings,
      places,
      mailWindow,
      takeover,
      setUp,
      openTab,
      otherTab,
    ],
  )
  return (
    <AppContext.Provider value={services}>
      <ActionsProvider>
        <PanelProvider>{children}</PanelProvider>
      </ActionsProvider>
    </AppContext.Provider>
  )
}

export function CalendarApp({ shown = null, findRequest = null, command = null, ...shell }: Props) {
  const [area, setArea] = useState(shell.settings.startArea)
  const { todayColor, todayOpacity } = shell.settings
  const [pending, setPending] = useState<TabCommandRun | null>(null)
  // Nur ein neuer Befehl wird ausgeführt
  useEffect(() => setPending(command?.run ?? null), [command])
  // Zeichnet alles neu, sobald sich im Speicher etwas ändert
  useStoreVersion(shell.store)
  // «Im Kalender zeigen» führt in den Bereich Planen, «Öffnen» der Erinnerung auch nach Heute
  const [target, setTarget] = useState<ShowRequest | null>(null)
  /** Ein Tag aus der Monatsleiste des Bereichs Heute: Der Bereich Planen beginnt dort */
  const [startDayMs, setStartDayMs] = useState<number | null>(null)
  // Ansicht, Tag, Dauer und Vorschläge von «Zeit finden» bleiben, solange der Tab offen ist
  const [find, setFind] = useState<FindState>(() => ({
    ...viewAt(shell.settings.findTimeView, (shell.now ?? Date.now)()),
    durationMinutes: shell.settings.findTimeDuration,
    slots: [],
    reply: null,
    editor: null,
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
    editor: EditorTarget | null = null,
  ) => {
    setFind((current) => ({
      ...current,
      ...viewAt(current.view, startMs ?? (shell.now ?? Date.now)()),
      durationMinutes: nearestDuration(
        durationMinutes,
        FIND_TIME_DURATIONS,
        shell.settings.findTimeDuration,
      ),
      reply,
      editor,
    }))
    changeArea('findTime')
  }
  // Nur ein neuer Wunsch führt hin
  useEffect(() => {
    if (!findRequest) return
    const { startMs, durationMinutes, reply, editor = null } = findRequest
    openFind(startMs, durationMinutes, reply, editor)
  }, [findRequest])
  const areas: AreaServices = {
    findTime: (startMs, durationMinutes) => openFind(startMs, durationMinutes, null),
    show: ({ calendarId, id, recurrenceId, startMs }) => {
      changeArea('plan')
      const at = (shell.now ?? Date.now)()
      setTarget({ ref: { calendarId, id, recurrenceId }, startMs, at, area: 'plan' })
    },
    command: pending,
    commandTaken: () => setPending(null),
  }
  return (
    <AreaContext.Provider value={areas}>
      <AppShell {...shell}>
        <TakeoverNotes />
        <MovedNotice />
        <main
          class="area"
          data-area={area}
          data-own-today={todayColor ? '' : undefined}
          data-today-ink={todayInk(todayColor, todayOpacity) ?? undefined}
          style={
            todayColor ? { '--today-color': todayColor, '--today-opacity': `${todayOpacity}%` } : {}
          }
        >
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
