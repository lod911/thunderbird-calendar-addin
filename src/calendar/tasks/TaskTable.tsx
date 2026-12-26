// Die Tabelle des Tabs «Linus-Aufgaben»: Kopf mit Sortieren, Spaltenmenü und Breitengriff,
// Filterzeile, Gruppen und die Zeilen der Aufgaben.
import { useRef, useState } from 'preact/hooks'
import type { Item } from '../../core/calendar/types'
import type { TextRange } from '../../core/search/highlight'
import { rowKey } from '../../core/store/calendar-store'
import {
  cellMarks,
  cellText,
  columnTitle,
  columnType,
  defaultWidth,
  isLate,
  type Table,
  type TableContext,
} from '../../core/tasks/table'
import {
  type ColumnId,
  effective,
  setFilter,
  setWidth,
  sortBy,
  type TaskView,
  toggleCollapsed,
  toggleGroup,
  toggleSort,
  toggleVisible,
  visibleColumns,
} from '../../core/tasks/task-view'
import { itemKey } from '../../core/view-cache/view-cache'
import { colorOf, t } from '../app-context'
import { Icon } from '../icons'
import { type MenuGroup, TableMenu } from './TableMenu'

/** Die Spalte mit dem runden Haken */
const CHECK_WIDTH = 34

interface Props {
  view: TaskView
  table: Table
  context: TableContext
  /** Die gewählten Zeilen und die Zeile, die im seitlichen Feld offen ist: als `rowKey` */
  selected: string[]
  openKey: string | null
  onView(view: TaskView): void
  onOpen(task: Item): void
  /** Strg+Klick: nimmt die Zeile in die Auswahl oder aus ihr heraus */
  onSelect(task: Item): void
  onToggle(task: Item): void
  onColumns(): void
}

function Marks({ text, ranges }: { text: string; ranges: TextRange[] }) {
  if (ranges.length === 0) return <>{text}</>
  const parts: preact.ComponentChildren[] = []
  let at = 0
  for (const [from, to] of ranges) {
    if (from > at) parts.push(text.slice(at, from))
    parts.push(<mark key={from}>{text.slice(from, to)}</mark>)
    at = to
  }
  if (at < text.length) parts.push(text.slice(at))
  return <>{parts}</>
}

interface CellProps {
  id: ColumnId
  task: Item
  view: TaskView
  context: TableContext
}

function Cell({ id, task, view, context }: CellProps) {
  const text = (
    <Marks text={cellText(id, task, context)} ranges={cellMarks(id, task, view, context)} />
  )
  if (id === 'title') {
    return (
      <>
        {(task.isSeries || task.recurrenceId !== null) && (
          <span class="rep" title={t('tasksSeriesHint')}>
            <Icon name="repeat" />
          </span>
        )}
        <span class="title">{text}</span>
      </>
    )
  }
  if (id === 'calendar') {
    return (
      <>
        <span class="tdot" style={{ background: colorOf(context.calendars, task) }} />
        {text}
      </>
    )
  }
  if (id === 'percent') {
    return (
      <>
        <span class="tpc" aria-hidden="true">
          <i style={{ width: `${task.percentComplete}%` }} />
        </span>
        {text}
      </>
    )
  }
  return text
}

interface OpenMenu {
  id: ColumnId
  x: number
  y: number
  origin: HTMLElement
}

export function TaskTable({
  view,
  table,
  context,
  selected,
  openKey,
  onView,
  onOpen,
  onSelect,
  onToggle,
  onColumns,
}: Props) {
  const shown = effective(view)
  const isFull = view.mode === 'full'
  const columns = visibleColumns(view)
  const widthOf = (id: ColumnId) =>
    view.columns.find((column) => column.id === id)?.width ?? defaultWidth(id)
  const total = CHECK_WIDTH + columns.reduce((sum, id) => sum + widthOf(id), 0)
  const [menu, setMenu] = useState<OpenMenu | null>(null)
  /** Die Spalte, an deren Griff gerade gezogen wird */
  const resizing = useRef<{ id: ColumnId; x: number; width: number } | null>(null)

  const menuGroups = (id: ColumnId): MenuGroup[] => {
    const title = columnTitle(id, t)
    const step = view.sort.find((entry) => entry.id === id)
    const isSingle = view.sort.length === 1
    return [
      [
        {
          id: 'asc',
          label: t('tasksSortAsc'),
          isChecked: isSingle && step?.desc === false,
          run: () => onView(sortBy(view, id, false)),
        },
        {
          id: 'desc',
          label: t('tasksSortDesc'),
          isChecked: isSingle && step?.desc === true,
          run: () => onView(sortBy(view, id, true)),
        },
      ],
      isFull
        ? [
            {
              id: 'group',
              label: t(view.group.includes(id) ? 'tasksGroupOff' : 'tasksGroupBy', title),
              run: () => onView(toggleGroup(view, id)),
            },
          ]
        : [],
      [
        {
          id: 'hide',
          label: t('tasksHideColumn'),
          isDisabled: columns.length === 1,
          run: () => onView(toggleVisible(view, id)),
        },
        {
          id: 'width',
          label: t('tasksDefaultWidth'),
          isDisabled: view.columns.find((column) => column.id === id)?.width === null,
          run: () => onView(setWidth(view, id, null)),
        },
      ],
      [{ id: 'columns', label: t('tasksColumnsOpen'), run: onColumns }],
    ]
  }

  return (
    <>
      <table class="ttable" aria-label={t('tasksTableLabel')} style={{ width: `${total}px` }}>
        <colgroup>
          <col style={{ width: `${CHECK_WIDTH}px` }} />
          {columns.map((id) => (
            <col key={id} data-col={id} style={{ width: `${widthOf(id)}px` }} />
          ))}
          <col />
        </colgroup>
        <thead>
          <tr>
            <th class="c0" />
            {columns.map((id) => {
              const title = columnTitle(id, t)
              const index = view.sort.findIndex((entry) => entry.id === id)
              const step = view.sort[index]
              return (
                <th
                  key={id}
                  scope="col"
                  data-col={id}
                  class={columnType(id) === 'number' ? 'num' : ''}
                  aria-sort={step ? (step.desc ? 'descending' : 'ascending') : undefined}
                >
                  <div class="th">
                    <button
                      type="button"
                      class="st"
                      title={t('tasksSortHint')}
                      onClick={(event) => onView(toggleSort(view, id, event.shiftKey))}
                    >
                      <span class="t">{title}</span>
                      {step && (
                        <span class="ar">
                          {step.desc ? '▼' : '▲'}
                          {view.sort.length > 1 ? index + 1 : ''}
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      class="cm"
                      aria-label={t('tasksColumnMenu', title)}
                      title={t('tasksColumnMenu', title)}
                      aria-haspopup="menu"
                      aria-expanded={menu?.id === id}
                      onClick={(event) => {
                        const box = event.currentTarget.getBoundingClientRect()
                        setMenu({ id, x: box.left, y: box.bottom + 2, origin: event.currentTarget })
                      }}
                    >
                      ⋮
                    </button>
                  </div>
                  {/* biome-ignore lint/a11y/noStaticElementInteractions: Griff für die Maus; mit der Tastatur über das Spaltenmenü */}
                  <span
                    class="trz"
                    title={t('tasksResizeHint')}
                    onPointerDown={(event) => {
                      if (event.button !== 0) return
                      event.preventDefault()
                      resizing.current = { id, x: event.clientX, width: widthOf(id) }
                      try {
                        event.currentTarget.setPointerCapture(event.pointerId)
                      } catch {
                        // Ohne echten Zeiger gibt es nichts festzuhalten
                      }
                    }}
                    onPointerMove={(event) => {
                      const drag = resizing.current
                      if (drag?.id !== id) return
                      onView(setWidth(view, id, drag.width + event.clientX - drag.x))
                    }}
                    onPointerUp={() => {
                      resizing.current = null
                    }}
                    onPointerCancel={() => {
                      resizing.current = null
                    }}
                    onDblClick={() => onView(setWidth(view, id, null))}
                  />
                </th>
              )
            })}
            <td />
          </tr>
          {isFull && (
            <tr class="tfl">
              <th class="c0" />
              {columns.map((id) => {
                const query = view.filter[id] ?? ''
                return (
                  <th key={id}>
                    <div class={`tfi${query === '' ? '' : ' on'}`}>
                      <input
                        type="text"
                        data-filter={id}
                        value={query}
                        placeholder={t('tasksFilterPlaceholder')}
                        aria-label={t('tasksFilterLabel', columnTitle(id, t))}
                        onInput={(event) => onView(setFilter(view, id, event.currentTarget.value))}
                      />
                      {query !== '' && (
                        <button
                          type="button"
                          class="tfx"
                          data-clear={id}
                          aria-label={t('tasksFilterClearOne', columnTitle(id, t))}
                          title={t('tasksFilterClearOne', columnTitle(id, t))}
                          // Das Drücken nimmt dem Feld den Fokus nicht
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={(event) => {
                            event.currentTarget.parentElement?.querySelector('input')?.focus()
                            onView(setFilter(view, id, ''))
                          }}
                        >
                          <Icon name="x" />
                        </button>
                      )}
                    </div>
                  </th>
                )
              })}
              <td />
            </tr>
          )}
        </thead>
        <tbody>
          {table.rows.map((row) => {
            if (row.kind === 'group') {
              return (
                <tr
                  key={`g ${row.path}`}
                  class={`tgrp${row.isLate ? ' bad' : ''}`}
                  data-path={row.path}
                  onClick={() => onView(toggleCollapsed(view, row.path))}
                >
                  <td
                    colSpan={columns.length + 2}
                    style={{ paddingLeft: `${10 + row.level * 18}px` }}
                  >
                    <button type="button" aria-expanded={!row.isClosed}>
                      <span class="tw" aria-hidden="true">
                        {row.isClosed ? '▸' : '▾'}
                      </span>
                      <span class="k">
                        {t('tasksGroupTitle', row.title)} {row.label}
                      </span>
                    </button>
                    <span class="n">{row.count}</span>
                  </td>
                </tr>
              )
            }
            const { task } = row
            const key = rowKey(task)
            const isReadOnly =
              task.isReadOnly ||
              (context.calendars.find((calendar) => calendar.id === task.calendarId)?.isReadOnly ??
                false)
            return (
              <tr
                key={key}
                class={`trow${task.isCompleted ? ' done' : ''}${selected.includes(key) ? ' sel' : ''}${
                  openKey === key ? ' open' : ''
                }`}
                data-id={task.id}
                data-key={itemKey(task)}
                tabIndex={0}
                aria-selected={selected.includes(key)}
                onClick={(event) =>
                  event.ctrlKey || event.metaKey ? onSelect(task) : onOpen(task)
                }
                onKeyDown={(event) => {
                  if (event.key !== 'Enter' || event.target !== event.currentTarget) return
                  event.preventDefault()
                  onOpen(task)
                }}
              >
                <td class="c0">
                  {/* biome-ignore lint/a11y/useSemanticElements: runder Haken wie in der Aufgabenliste */}
                  <button
                    type="button"
                    class="tbox"
                    role="checkbox"
                    aria-checked={task.isCompleted}
                    aria-label={t(
                      task.isCompleted ? 'tasksCheckReopen' : 'tasksCheckDone',
                      task.title,
                    )}
                    disabled={isReadOnly}
                    onClick={(event) => {
                      event.stopPropagation()
                      onToggle(task)
                    }}
                  >
                    <Icon name="check" />
                  </button>
                </td>
                {columns.map((id) => (
                  <td
                    key={id}
                    data-col={id}
                    class={`${columnType(id) === 'number' ? 'num' : ''}${
                      id === 'due' && !task.isCompleted && isLate(task, context.nowMs)
                        ? ' late'
                        : ''
                    }`}
                  >
                    <Cell id={id} task={task} view={shown} context={context} />
                  </td>
                ))}
                <td />
              </tr>
            )
          })}
        </tbody>
      </table>
      {menu && (
        <TableMenu
          title={t('tasksColumnMenu', columnTitle(menu.id, t))}
          groups={menuGroups(menu.id)}
          x={menu.x}
          y={menu.y}
          onClose={(keepsFocus) => {
            setMenu(null)
            if (keepsFocus && menu.origin.isConnected) menu.origin.focus()
          }}
        />
      )}
    </>
  )
}
