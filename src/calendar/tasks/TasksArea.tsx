// Der Tab «Linus-Aufgaben»: Kopfzeile, Seitenleiste, Tabelle und das seitliche Feld.
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { endsWaiting } from '../../core/assign/assign'
import { visibleItems } from '../../core/calendar/choice'
import type { Item } from '../../core/calendar/types'
import type { CommandRun, CommandTarget, TableAction } from '../../core/commands/commands'
import type { MenuRequest } from '../../core/commands/request'
import type { OwnWrites } from '../../core/feedback/about'
import { formatDateNumeric } from '../../core/format/format'
import { rowKey } from '../../core/store/calendar-store'
import { reveal } from '../../core/tasks/reveal'
import {
  buildTable,
  columnTitle,
  dueOf,
  filterParts,
  sideViewLabel,
  type TableContext,
  taskCalendars,
} from '../../core/tasks/table'
import {
  clearFilters,
  effective,
  hasFilter,
  hasOrder,
  resetOrder,
  resetView,
  type TaskView,
  toggleGroup,
} from '../../core/tasks/task-view'
import { itemKey } from '../../core/view-cache/view-cache'
import { impliedScope, undoChanges } from '../../core/write/question'
import { useActions } from '../actions'
import { type ShowRequest, t, useApp, useNow, useStoreVersion } from '../app-context'
import { CommandMenu } from '../commands/CommandMenu'
import { isDialogOpen, useCommandsShortcut } from '../commands/shortcut'
import { useSiblingCommand } from '../commands/sibling-command'
import { Icon } from '../icons'
import { useItemMenu } from '../menu/ItemMenu'
import { useItemCommand } from '../menu/item-command'
import { ItemPanel } from '../panel/ItemPanel'
import { usePanel } from '../panel/panel-context'
import { SettingsDialog } from '../settings/SettingsDialog'
import { ColumnsDialog } from './ColumnsDialog'
import { RangePicker } from './RangePicker'
import { type MenuGroup, TableMenu } from './TableMenu'
import { TaskSide } from './TaskSide'
import { TaskTable } from './TaskTable'
import './tasks.css'

interface Props {
  view: TaskView
  onView(view: TaskView): void
  /** Holt den Kalender-Tab nach vorn und zeigt dort den Tag der Aufgabe */
  showInCalendar(task: Item): void
  /** Das Kürzel für das Befehlsmenü wurde ausserhalb der Seite gedrückt */
  menuRequest: MenuRequest | null
  /** Eine Aufgabe, die ein anderes Linus-Add-in zeigen will (K12.15) */
  shown: ShowRequest | null
}

const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

/** Der Vorgang «Aufgaben lesen»: Gelingt er, geht der Fehler von vorher */
const READING = 'tasks\nread'

export function TasksArea({ view, onView, showInCalendar, menuRequest, shown: shownTask }: Props) {
  const { store, now, settings, openTab } = useApp()
  const actions = useActions()
  const panel = usePanel()
  const nowMs = useNow(now)
  const version = useStoreVersion(store)
  const [selected, setSelected] = useState<string[]>([])
  const [isRangeShown, setRangeShown] = useState(false)
  const [isColumnsShown, setColumnsShown] = useState(false)
  const [isSettingsShown, setSettingsShown] = useState(false)
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null)
  const gear = useRef<HTMLButtonElement>(null)
  /** Das eben abgehakte Vorkommen einer Serie: Rückt die Zeile weiter, folgt die Meldung */
  const stepped = useRef<{
    before: Item
    reported: Promise<number | null>
    writes: OwnWrites
  } | null>(null)

  /** Liest alle Aufgaben; `false`: Es ist gescheitert und schon gemeldet */
  const read = useCallback(async (): Promise<boolean> => {
    try {
      await store.watchTaskRows()
      return true
    } catch (error) {
      console.error('[Linus-Kalender] Aufgaben nicht lesbar', error)
      actions.toast(t('tasksUnreadable', errorText(error)), { about: [READING], isError: true })
      return false
    }
  }, [store, actions.toast])
  useEffect(() => void read(), [read])

  const { calendars } = store
  const context = useMemo<TableContext>(() => ({ nowMs, calendars, t }), [nowMs, calendars])
  // `version` steht für den Bestand: Mit ihm ändern sich die Zeilen
  const all = useMemo(() => store.taskRows(), [store, version])
  const table = useMemo(() => buildTable(all, view, context), [all, view, context])
  const shown = effective(view)
  const chosen = table.tasks.filter((task) => selected.includes(rowKey(task)))
  const opened = panel.state?.draft.item ?? null
  const unread = store
    .taskRowErrors()
    .map((id) => store.calendar(id)?.name ?? id)
    .join(', ')

  // Eine Serie zeigt nach dem Abhaken ihr nächstes Vorkommen: Das sagt die Meldung
  useEffect(() => {
    if (!stepped.current) return
    const { before, reported, writes } = stepped.current
    const row = all.find((task) => rowKey(task) === rowKey(before))
    if (row && row.recurrenceId === before.recurrenceId) return
    stepped.current = null
    const due = row && !row.isCompleted ? dueOf(row) : null
    if (due === null) return
    const about = [rowKey(before)]
    // Sie tritt an die Stelle von «Erledigt: …»
    void reported.then((id) => {
      if (id === null) return
      actions.dismissToast(id)
      actions.toast(t('tasksSeriesDone', before.title, formatDateNumeric(due)), {
        about,
        writes,
        undo: () => {
          store
            .modify({ ...before, isCompleted: true }, { isCompleted: false }, { scope: 'this' })
            .catch((error: unknown) =>
              actions.toast(t('saveFailed', before.title, errorText(error)), {
                about,
                isError: true,
              }),
            )
        },
      })
    })
  }, [all])

  // Eine Aufgabe, die ein anderes Linus-Add-in zeigen will (K12.15): einmal, sobald sie gelesen
  // ist. Ihr Feld geht auf, und nur was ihre Zeile verdeckt, ändert sich an der Ansicht.
  const [toShow, setToShow] = useState<ShowRequest | null>(null)
  const [revealed, setRevealed] = useState<string | null>(null)
  useEffect(() => setToShow(shownTask), [shownTask])
  useEffect(() => {
    const found = toShow && reveal(all, view, context, rowKey(toShow.ref))
    if (!found) return
    setToShow(null)
    if (found.change !== 'none') onView(found.view)
    if (found.change === 'cleared') actions.toast(t('tasksRevealed'))
    panel.openItem(found.task)
    setRevealed(rowKey(found.task))
  }, [toShow, all])
  // Erst wenn die Zeile gezeichnet ist, lässt sie sich ins Bild rollen
  useEffect(() => {
    if (revealed === null || !opened || rowKey(opened) !== revealed) return
    setRevealed(null)
    document.querySelector('.ttable tr.trow.open')?.scrollIntoView({ block: 'center' })
  }, [revealed, opened, table])

  async function toggle(task: Item): Promise<void> {
    const isStep = !task.isCompleted && task.recurrenceId !== null
    const writes = actions.trackWrites([task])
    const reported = actions.toggleDone(task, writes)
    if (isStep) stepped.current = { before: task, reported, writes }
    const isDone = (await reported) !== null
    if (!isDone && stepped.current?.before === task) stepped.current = null
  }

  /** Die gewählten Aufgaben zusammen abhaken oder wieder öffnen: eine Meldung, ein «Rückgängig» */
  async function setDone(isCompleted: boolean): Promise<void> {
    const targets = chosen.filter((task) => task.isCompleted !== isCompleted)
    const writes = actions.trackWrites(targets)
    const undos: ReturnType<typeof undoChanges>[] = []
    const errors: string[] = []
    const failed: string[] = []
    for (const task of targets) {
      const changes = endsWaiting(task, { isCompleted })
      const scope = impliedScope(task, changes)
      const options = scope ? { scope } : {}
      try {
        const saved = await writes.run([rowKey(task)], () => store.modify(task, changes, options))
        undos.push(undoChanges(task, changes, saved, options))
      } catch (error) {
        errors.push(errorText(error))
        failed.push(rowKey(task))
      }
    }
    setSelected([])
    if (errors.length > 0) {
      actions.toast(t('tasksBulkFailed', errors.length, targets.length, errors[0] ?? ''), {
        about: failed,
        isError: true,
      })
      return
    }
    actions.toast(t(isCompleted ? 'tasksBulkDone' : 'tasksBulkReopened', undos.length), {
      about: targets.map(rowKey),
      writes,
      undo: () => {
        for (const undo of undos) {
          store.modify(undo.item, undo.changes, undo.options).catch((error: unknown) =>
            actions.toast(t('saveFailed', undo.item.title, errorText(error)), {
              about: [rowKey(undo.item)],
              isError: true,
            }),
          )
        }
      },
    })
  }

  const itemMenu = useItemMenu({
    findItem: (key) => table.tasks.find((task) => itemKey(task) === key),
    onEdit: (task) => panel.openItem(task),
    onSelect: () => {},
    showInCalendar,
  })

  // Das Befehlsmenü (Ctrl+Shift+P): Es wirkt auf die Aufgabe im seitlichen Feld, sonst auf die
  // eine gewählte Zeile; gelesen wird sie frisch aus dem Bestand
  const [isCommandsShown, setCommandsShown] = useState(false)
  useCommandsShortcut(() => setCommandsShown(true))
  useEffect(() => {
    if (menuRequest && !isDialogOpen()) setCommandsShown(true)
  }, [menuRequest])
  const itemCommands = useItemCommand((task) => panel.openItem(task), showInCalendar)
  const pointed = opened ?? (chosen.length === 1 ? chosen[0] : undefined)
  const current = pointed
    ? (all.find((task) => rowKey(task) === rowKey(pointed)) ?? store.find(pointed) ?? null)
    : null
  const target: CommandTarget = current ? { kind: 'item', item: current } : { kind: 'none' }
  const refresh = async () => {
    if (await read()) actions.toast(t('tasksRefreshed'), { about: [READING] })
  }
  const tableActions: Record<TableAction, () => void> = {
    columns: () => setColumnsShown(true),
    resetView: () => onView(resetView(view)),
    resetFilters: () => onView(clearFilters(view)),
    resetOrder: () => onView(resetOrder(view)),
    refresh: () => void refresh(),
  }
  const runSibling = useSiblingCommand()
  function runCommand(run: CommandRun): void {
    // Erst schliessen: Der Fokus geht zurück, bevor der Befehl ihn etwa ins Feld setzt
    setCommandsShown(false)
    if (run.kind === 'new') panel.openNew(run.type)
    else if (run.kind === 'settings') setSettingsShown(true)
    else if (run.kind === 'table') tableActions[run.action]()
    else if (run.kind === 'openTab') openTab?.(run.tab)
    else if (run.kind === 'sibling') runSibling(run.addonId, run.id)
    else if (current && run.kind === 'item') itemCommands.run(current, run.command)
    else if (current && run.kind === 'moveCalendar') itemCommands.moveTo(current, run.calendarId)
  }

  const hidden = settings.hiddenCalendarIds
  const panelFilter = useCallback((list: Item[]) => visibleItems(list, hidden), [hidden])

  const menuGroups: MenuGroup[] = [
    [
      {
        id: 'simple',
        label: t('tasksModeSimple'),
        isChecked: view.mode === 'simple',
        run: () => onView({ ...view, mode: 'simple' }),
      },
      {
        id: 'full',
        label: t('tasksModeFull'),
        isChecked: view.mode === 'full',
        run: () => onView({ ...view, mode: 'full' }),
      },
    ],
    [{ id: 'columns', label: t('tasksColumnsOpen'), run: tableActions.columns }],
    [
      { id: 'reset-view', label: t('tasksResetView'), run: tableActions.resetView },
      {
        id: 'reset-filters',
        label: t('tasksResetFilters'),
        isDisabled: !hasFilter(view),
        run: tableActions.resetFilters,
      },
      {
        id: 'reset-order',
        label: t('tasksResetOrder'),
        isDisabled: !hasOrder(view),
        run: tableActions.resetOrder,
      },
    ],
    [
      { id: 'refresh', label: t('tasksRefresh'), run: refresh },
      { id: 'settings', label: t('tasksSettingsOpen'), run: () => setSettingsShown(true) },
    ],
  ]

  return (
    <>
      <header class="tb">
        <button
          type="button"
          class="ib"
          data-act="side"
          aria-label={t(view.sideOpen ? 'tasksSideCollapse' : 'tasksSideExpand')}
          title={t(view.sideOpen ? 'tasksSideCollapse' : 'tasksSideExpand')}
          aria-pressed={view.sideOpen}
          onClick={() => onView({ ...view, sideOpen: !view.sideOpen })}
        >
          <Icon name="side" />
        </button>
        <button
          type="button"
          class="btn pri"
          data-act="new-task"
          title={t('tasksNewHint')}
          onClick={() => panel.openNew('task')}
        >
          <Icon name="plus" />
          <span class="lbl">{t('tasksNew')}</span>
        </button>
        <h1 class="ttl">{t('tasksName')}</h1>
        <span class="vw">{sideViewLabel(view.side.view, t)}</span>
        <span class="sp" />
        <input
          type="search"
          class="tsearch"
          value={view.search}
          placeholder={t('tasksSearch')}
          aria-label={t('tasksSearch')}
          onInput={(event) => onView({ ...view, search: event.currentTarget.value })}
        />
        <button
          type="button"
          class="btn"
          data-act="commands"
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
          ref={gear}
          data-act="table-menu"
          aria-label={t('tasksTableMenu')}
          title={t('tasksTableMenu')}
          aria-haspopup="menu"
          aria-expanded={menuAt !== null}
          onClick={(event) => {
            const box = event.currentTarget.getBoundingClientRect()
            setMenuAt({ x: box.right - 280, y: box.bottom + 4 })
          }}
        >
          <Icon name="gear" />
        </button>
      </header>
      <div class="body">
        {view.sideOpen && (
          <TaskSide
            side={view.side}
            calendars={taskCalendars(calendars)}
            counts={table.viewCounts}
            onSide={(side) => onView({ ...view, side })}
            onPickRange={() => setRangeShown(true)}
          />
        )}
        <div class="tcontent">
          {unread !== '' && (
            <div class="tbar err" role="alert">
              {t('tasksUnreadable', unread)}
            </div>
          )}
          {hasFilter(shown) && (
            <div class="tbar flt">
              <span class="txt" role="status">
                {[
                  t('tasksFiltered', table.count, table.scopeCount),
                  ...filterParts(view, context),
                ].join(' · ')}
              </span>
              <button
                type="button"
                class="ib"
                data-act="clear-filters"
                aria-label={t('tasksFilterClear')}
                title={t('tasksFilterClear')}
                onClick={() => onView(clearFilters(view))}
              >
                <Icon name="x" />
              </button>
            </div>
          )}
          {shown.group.length > 0 && (
            // biome-ignore lint/a11y/useSemanticElements: Leiste mit Marken, kein Formular
            <div class="tbar grp" role="group" aria-label={t('tasksGroupLabel')}>
              <span>{t('tasksGroupedBy')}</span>
              {shown.group.map((id) => (
                <span key={id} class="tchip" data-group={id}>
                  {columnTitle(id, t)}
                  <button
                    type="button"
                    aria-label={t('tasksUngroup', columnTitle(id, t))}
                    title={t('tasksUngroup', columnTitle(id, t))}
                    onClick={() => onView(toggleGroup(view, id))}
                  >
                    <Icon name="x" />
                  </button>
                </span>
              ))}
              <button
                type="button"
                class="tlink"
                data-act="collapse-all"
                onClick={() => onView({ ...view, collapsed: table.groupPaths })}
              >
                {t('tasksCollapseAll')}
              </button>
              <button
                type="button"
                class="tlink"
                data-act="expand-all"
                onClick={() => onView({ ...view, collapsed: [] })}
              >
                {t('tasksExpandAll')}
              </button>
            </div>
          )}
          <div class="tscroll">
            {/* Auch ohne Zeilen bleiben Spaltenköpfe und Filterzeile: Sonst liesse sich ein
                Filter, der nichts findet, nicht mehr ändern */}
            <TaskTable
              view={view}
              table={table}
              context={context}
              selected={selected}
              openKey={opened ? rowKey(opened) : null}
              onView={onView}
              onOpen={(task) => {
                setSelected([])
                panel.openItem(task)
              }}
              onSelect={(task) => {
                const key = rowKey(task)
                setSelected((keys) =>
                  keys.includes(key) ? keys.filter((other) => other !== key) : [...keys, key],
                )
              }}
              onToggle={(task) => void toggle(task)}
              onColumns={() => setColumnsShown(true)}
            />
            {table.count === 0 && <p class="tempty">{t('tasksEmpty')}</p>}
          </div>
          {chosen.length > 0 && (
            // biome-ignore lint/a11y/useSemanticElements: Leiste mit Knöpfen, kein Formular
            <div class="tbulk" role="group" aria-label={t('tasksSelected', chosen.length)}>
              <b class="cnt">{t('tasksSelected', chosen.length)}</b>
              <button
                type="button"
                class="btn sm"
                data-act="bulk-done"
                disabled={chosen.every((task) => task.isCompleted)}
                onClick={() => void setDone(true)}
              >
                <Icon name="check" />
                {t('taskDone')}
              </button>
              <button
                type="button"
                class="btn sm"
                data-act="bulk-reopen"
                disabled={chosen.every((task) => !task.isCompleted)}
                onClick={() => void setDone(false)}
              >
                {t('taskReopen')}
              </button>
              <button
                type="button"
                class="btn sm"
                data-act="bulk-clear"
                onClick={() => setSelected([])}
              >
                {t('tasksBulkClear')}
              </button>
            </div>
          )}
          <div class="tfoot">
            <span class="cnt">
              {table.count === 1 ? t('tasksCountOne') : t('tasksCountMany', table.count)}
            </span>
            {table.lateCount > 0 && <span class="bad">{t('tasksLateCount', table.lateCount)}</span>}
            <span class="sp" />
            <span>{t('tasksFootHint')}</span>
          </div>
        </div>
        <ItemPanel filter={panelFilter} />
      </div>
      {menuAt && (
        <TableMenu
          title={t('tasksTableMenu')}
          groups={menuGroups}
          x={menuAt.x}
          y={menuAt.y}
          onClose={(keepsFocus) => {
            setMenuAt(null)
            if (keepsFocus) gear.current?.focus()
          }}
        />
      )}
      {isRangeShown && (
        <RangePicker
          range={view.side}
          tasks={all}
          nowMs={nowMs}
          onChange={({ from, to }) => onView({ ...view, side: { ...view.side, from, to } })}
          onClose={() => setRangeShown(false)}
        />
      )}
      {isColumnsShown && (
        <ColumnsDialog view={view} onView={onView} onClose={() => setColumnsShown(false)} />
      )}
      {isSettingsShown && <SettingsDialog onClose={() => setSettingsShown(false)} />}
      {isCommandsShown && (
        <CommandMenu
          place="tasks"
          target={target}
          onRun={runCommand}
          onClose={() => setCommandsShown(false)}
        />
      )}
      {itemMenu}
    </>
  )
}
