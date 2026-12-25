// Bereich «Planen»: Kopfzeile mit Blättern und Ansicht, darunter die gewählte Ansicht.
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { visibleItems } from '../../core/calendar/choice'
import type { Item, ItemRef } from '../../core/calendar/types'
import { applyDrop, type DropDefaults, describeChange } from '../../core/drag/drop-rule'
import { describeResize } from '../../core/drag/resize-rule'
import {
  formatMonthTitle,
  formatMonthTitleShort,
  formatWeekTitle,
  formatWeekTitleShort,
} from '../../core/format/format'
import {
  anchorMonth,
  miniStepped,
  type PlanPosition,
  positionAt,
  rangeOf,
  scrolled,
  stepped,
  switched,
} from '../../core/layout/plan-position'
import { itemsInViews } from '../../core/layout/task-list'
import { applyPick, type PickView } from '../../core/pick/pick'
import { type Area, firstView, VIEWS, type View } from '../../core/settings/settings'
import { addDays } from '../../core/time/week'
import { itemKey } from '../../core/view-cache/view-cache'
import { useActions } from '../actions'
import { type ShowRequest, t, useApp, useNow, useStoreVersion } from '../app-context'
import { Toolbar } from '../CalendarApp'
import { useDrag } from '../drag/use-drag'
import { Icon, type IconName } from '../icons'
import { useItemMenu } from '../menu/ItemMenu'
import { useSpotMenu } from '../menu/SpotMenu'
import { ItemPanel } from '../panel/ItemPanel'
import { usePanel } from '../panel/panel-context'
import { WhenPicker } from '../pick/WhenPicker'
import { Sidebar } from '../side/Sidebar'
import { TaskList } from '../side/TaskList'
import { useMedia } from '../use-media'
import { DayColumnsView } from './DayColumnsView'
import { MonthView } from './MonthView'
import { WeekView } from './WeekView'

interface Props {
  area: Area
  onArea(area: Area): void
  /** «Im Kalender zeigen»: die Woche dieses Eintrags, er selbst gewählt */
  shown?: ShowRequest | null
  /** Beginnt bei diesem Tag statt bei heute (Klick in der Monatsleiste des Bereichs Heute) */
  startDayMs?: number | null
}

const VIEW_LABELS: Record<View, { label: string; icon: IconName }> = {
  dayColumns: { label: 'viewDayColumns', icon: 'cols' },
  week: { label: 'viewWeek', icon: 'week' },
  month: { label: 'viewMonth', icon: 'month' },
}

/** Ein gezogener Eintrag, dem Tag oder Uhrzeit noch fehlen */
interface Picking {
  item: Item
  view: PickView
  dayMs: number
  isStepped: boolean
}

/** Was in Woche, Tagesspalten und Monat den heutigen Tag ausmacht */
const TODAY_MARKS = '.wkh .dh.today, .wka .adc .today, .tgc.today, .dcol.today, .mc.t'
const FLASH_MS = 1400
/** Rahmen und Tönung, die auf den gewohnten Zustand zurückgehen: in der eigenen Farbe für heute, sonst in der Akzentfarbe */
const FLASH_COLOR = 'var(--today-color, var(--accent))'
const FLASH_EDGE = `3px solid ${FLASH_COLOR}`
const FLASH_TINT = `color-mix(in srgb, ${FLASH_COLOR} 45%, transparent)`
const FLASH: Keyframe[] = [
  {
    outline: FLASH_EDGE,
    outlineOffset: '-3px',
    backgroundColor: FLASH_TINT,
  },
  {
    outline: FLASH_EDGE,
    outlineOffset: '-3px',
    backgroundColor: FLASH_TINT,
    offset: 0.35,
  },
  { outline: '3px solid transparent', outlineOffset: '-3px' },
]

/**
 * Darunter hat die Aufgabenliste neben der Ansicht keinen Platz: Sie bleibt zu, bis der Knopf sie
 * über die Ansicht legt. Dieselbe Grenze wie beim seitlichen Feld, siehe calendar.css.
 */
const NARROW = '(max-width: 1179px)'

/** So viele Pixel des Mausrads (oder des Tastfelds) sind ein Schritt */
const WHEEL_STEP_PX = 50

export function PlanArea({ area, onArea, shown = null, startDayMs = null }: Props) {
  const { store, settings, updateSettings, now } = useApp()
  const nowMs = useNow(now)
  const [position, setPosition] = useState<PlanPosition>(() =>
    positionAt(firstView(settings), startDayMs ?? now()),
  )
  // Für die Startansicht «Letzte geöffnete Ansicht». Erst nach dem Zeichnen: Die geänderten
  // Einstellungen zeichnen alles neu, und das darf nicht mitten im Zeichnen beginnen.
  useEffect(() => {
    if (position.view === settings.lastView) return
    let isCurrent = true
    queueMicrotask(() => isCurrent && updateSettings({ lastView: position.view }))
    return () => {
      isCurrent = false
    }
  }, [position.view])
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [todayAsked, setTodayAsked] = useState(0)
  useEffect(() => {
    if (!shown) return
    // Eine ungeplante Aufgabe steht in der Aufgabenliste; die Woche bleibt, wo sie ist
    if (shown.startMs !== null) setPosition(positionAt('week', shown.startMs))
    setSelectedKey(itemKey(shown.ref))
  }, [shown])
  // Nach «Heute» leuchtet der heutige Tag kurz auf, damit das Auge ihn sofort findet
  const body = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (todayAsked === 0) return
    for (const element of body.current?.querySelectorAll(TODAY_MARKS) ?? []) {
      element.animate(FLASH, { duration: FLASH_MS, easing: 'ease-out' })
    }
  }, [todayAsked])
  const [picking, setPicking] = useState<Picking | null>(null)
  const actions = useActions()
  const panel = usePanel()
  const wheelRest = useRef(0)
  // Ein Wunsch mit offenem Feld (V180): Es geht einmal auf, sobald der Eintrag gelesen ist
  const [toOpen, setToOpen] = useState<ItemRef | null>(null)
  useEffect(() => setToOpen(shown?.isOpen ? shown.ref : null), [shown])
  const storeVersion = useStoreVersion(store)
  useEffect(() => {
    const item = toOpen && store.find(toOpen)
    if (!item) return
    setToOpen(null)
    panel.openItem(item)
  }, [toOpen, storeVersion])

  const { view, firstDayMs } = position
  const { startMs, endMs } = rangeOf(position)
  const monthMs = anchorMonth(position)
  const move = (change: (current: PlanPosition) => PlanPosition) => setPosition(change)

  useEffect(() => {
    store.show(startMs, endMs).catch((error: unknown) => {
      console.error('[Linus-Kalender] Lesen fehlgeschlagen', error)
    })
  }, [store, startMs, endMs])

  const hidden = settings.hiddenCalendarIds
  const filter = useCallback((list: Item[]) => visibleItems(list, hidden), [hidden])
  // Was Woche, Tagesspalten und Monat zeigen: ohne erledigte oder ganz ohne Aufgaben (K8.4)
  const { tasksInViews, completedShown } = settings
  const viewFilter = useCallback(
    (list: Item[]) => itemsInViews(filter(list), { tasksInViews, completedShown }),
    [filter, tasksInViews, completedShown],
  )
  const isNarrow = useMedia(NARROW)
  const [isListOver, setListOver] = useState(false)
  const isListShown = isNarrow ? isListOver : settings.taskListShown
  const showList = (isShown: boolean) =>
    isNarrow ? setListOver(isShown) : updateSettings({ taskListShown: isShown })

  /**
   * Woche und Tagesspalten: Shift und Rad wandern tageweise; das Rad allein scrollt die Uhrzeit.
   * Monat: Das Rad läuft wochenweise weiter durchs Jahr (E23).
   */
  const onWheel = (event: WheelEvent) => {
    const isBeside = event.target instanceof Element && event.target.closest('.side, .tasks')
    if (event.ctrlKey || isBeside) return
    if (view === 'month' ? event.shiftKey : !event.shiftKey) return
    // Firefox meldet das Rad mit Shift als seitliche Bewegung
    const delta = event.deltaY || event.deltaX
    if (delta === 0) return
    event.preventDefault()
    wheelRest.current += event.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? delta : delta * 100
    const steps = Math.trunc(wheelRest.current / WHEEL_STEP_PX)
    if (steps === 0) return
    wheelRest.current = 0
    move((current) => scrolled(current, Math.sign(steps)))
  }

  const failed = store
    .failedCalendars()
    .map((calendarId) => store.calendar(calendarId)?.name ?? calendarId)
  const { pending } = actions
  const pendingKey = pending && itemKey(pending)
  // Solange noch gefragt wird, steht der Eintrag schon am neuen Ort
  const inRange = filter(store.itemsIn(startMs, endMs))
    .filter((item) => itemKey(item) !== pendingKey)
    .concat(pending ? [pending] : [])
  const items = itemsInViews(inRange, { tasksInViews, completedShown })

  const defaults = useMemo<DropDefaults>(
    () => ({ eventStart: settings.newEventStart, taskStart: settings.newTaskStart }),
    [settings.newEventStart, settings.newTaskStart],
  )
  // Auch was nur in der Aufgabenliste steht, lässt sich wählen und ziehen
  const findItem = (key: string) =>
    inRange.find((item) => itemKey(item) === key) ??
    store.openTasks().find((task) => itemKey(task) === key)
  const openItem = (item: Item) => {
    setSelectedKey(itemKey(item))
    panel.openItem(item)
  }
  const menu = useItemMenu({
    findItem,
    onEdit: openItem,
    onSelect: (item) => setSelectedKey(itemKey(item)),
  })
  const spotMenu = useSpotMenu()
  useDrag({
    defaults,
    findItem,
    itemsOn: (dayMs) => viewFilter(store.itemsIn(dayMs, addDays(dayMs, 1))),
    onOpen: openItem,
    onDrop: (item, target, grabDays) => {
      const result = applyDrop(item, target, defaults, grabDays)
      if (!result) return
      if ('pick' in result) {
        // Der Tag steht noch nicht fest (Monatsleiste) oder die Uhrzeit fehlt: im Overlay wählen
        return setPicking({
          item,
          view: result.pick === 'months' ? 'months' : 'day',
          dayMs: result.dayMs ?? monthMs,
          isStepped: target.kind !== 'daycol',
        })
      }
      setSelectedKey(itemKey(item))
      void actions.change(item, result.changes, describeChange(item, result.changes, t))
    },
    onResize: (item, changes) => {
      void actions.change(item, changes, describeResize(item, changes, t))
    },
  })

  return (
    <>
      <Toolbar
        area={area}
        onArea={onArea}
        selected={selectedKey === null ? null : (findItem(selectedKey) ?? null)}
        end={
          <button
            type="button"
            class="ib"
            data-act="tasks"
            aria-label={t('taskListToggle')}
            title={t('taskListToggleShort')}
            aria-pressed={isListShown}
            onClick={() => showList(!isListShown)}
          >
            <Icon name="sideRight" />
          </button>
        }
      >
        <button
          type="button"
          class="btn nav-today"
          data-shrink="5"
          aria-label={t('navToday')}
          title={t('navTodayHint')}
          onClick={() => {
            setPosition(positionAt(view, now()))
            setTodayAsked((count) => count + 1)
          }}
        >
          <Icon name="today" />
          <span class="lbl">{t('navToday')}</span>
        </button>
        <button
          type="button"
          class="ib"
          aria-label={t('navBack')}
          title={t('navBack')}
          onClick={() => move((current) => stepped(current, -1))}
        >
          <Icon name="left" />
        </button>
        <button
          type="button"
          class="ib"
          aria-label={t('navForward')}
          title={t('navForward')}
          onClick={() => move((current) => stepped(current, 1))}
        >
          <Icon name="right" />
        </button>
        {/* Die Kurzform setzt das CSS davor, wenn die Kopfzeile eng wird (V131) */}
        <span
          class="ttl"
          data-short={
            view === 'month' ? formatMonthTitleShort(monthMs) : formatWeekTitleShort(firstDayMs)
          }
        >
          <span class="long">
            {view === 'month' ? formatMonthTitle(monthMs) : formatWeekTitle(firstDayMs)}
          </span>
        </span>
        {/* biome-ignore lint/a11y/useSemanticElements: Knopfgruppe, kein Formular */}
        <div class="seg" role="group" aria-label={t('viewGroupLabel')}>
          {VIEWS.map((candidate) => (
            <button
              key={candidate}
              type="button"
              data-view={candidate}
              data-shrink="2"
              aria-pressed={candidate === view}
              title={t(VIEW_LABELS[candidate].label)}
              onClick={() => move((current) => switched(current, candidate, now()))}
            >
              <Icon name={VIEW_LABELS[candidate].icon} />
              <span class="lbl">{t(VIEW_LABELS[candidate].label)}</span>
            </button>
          ))}
        </div>
      </Toolbar>
      {failed.length > 0 && (
        <div class="notice" role="status">
          <Icon name="warn" />
          {t('calendarsUnreadable', failed.join(', '))}
        </div>
      )}
      {spotMenu}
      <div class="body" ref={body} onWheel={onWheel}>
        <Sidebar
          monthMs={monthMs}
          week={view === 'month' ? null : { startMs, endMs }}
          nowMs={nowMs}
          filter={filter}
          onGoto={(dayMs) => setPosition(positionAt(view, dayMs))}
          onMonthStep={(direction) => move((current) => miniStepped(current, direction))}
        />
        {view === 'week' && (
          <WeekView firstDayMs={firstDayMs} items={items} nowMs={nowMs} selectedKey={selectedKey} />
        )}
        {view === 'dayColumns' && (
          <DayColumnsView
            firstDayMs={firstDayMs}
            items={items}
            nowMs={nowMs}
            selectedKey={selectedKey}
            todayAsked={todayAsked}
          />
        )}
        {view === 'month' && (
          <MonthView
            weeks={Array.from({ length: position.weekCount }, (_, index) =>
              addDays(firstDayMs, 7 * index),
            )}
            monthMs={monthMs}
            items={items}
            nowMs={nowMs}
            selectedKey={selectedKey}
            onShowWeek={(dayMs) => setPosition(positionAt('week', dayMs))}
          />
        )}
        {isListShown && (
          <TaskList
            shown={inRange}
            range={{ startMs, endMs }}
            nowMs={nowMs}
            selectedKey={selectedKey}
            filter={filter}
            onClose={() => showList(false)}
          />
        )}
        <ItemPanel filter={filter} />
      </div>
      {menu}
      {picking && (
        <WhenPicker
          item={picking.item}
          mode="move"
          initialView={picking.view}
          initialDayMs={picking.dayMs}
          isStepped={picking.isStepped}
          filter={viewFilter}
          onClose={() => setPicking(null)}
          onPick={(target) => {
            const changes = applyPick(picking.item, target, defaults)
            setPicking(null)
            if (!changes) return
            setSelectedKey(itemKey(picking.item))
            void actions.change(picking.item, changes, describeChange(picking.item, changes, t))
          }}
        />
      )}
    </>
  )
}
