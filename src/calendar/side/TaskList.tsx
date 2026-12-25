// Aufgabenliste rechts neben Woche, Tagesspalten und Monat (K8.4): überfällige Aufgaben, die
// Aufgaben des gezeigten Zeitraums und die ungeplanten.
import type { Item } from '../../core/calendar/types'
import { taskListSections } from '../../core/layout/task-list'
import type { Settings } from '../../core/settings/settings'
import { itemKey } from '../../core/view-cache/view-cache'
import { t, useApp } from '../app-context'
import { Icon } from '../icons'
import { ItemCard } from '../plan/ItemCard'

interface Props {
  /** Die Einträge des gezeigten Zeitraums, auch die in den Ansichten ausgeblendeten */
  shown: Item[]
  range: { startMs: number; endMs: number }
  nowMs: number
  selectedKey: string | null
  filter(items: Item[]): Item[]
  onClose(): void
}

type Option = keyof Pick<Settings, 'tasksInViews' | 'completedShown'>
const OPTIONS: [Option, string][] = [
  ['tasksInViews', 'taskListInViews'],
  ['completedShown', 'taskListCompleted'],
]

export function TaskList({ shown, range, nowMs, selectedKey, filter, onClose }: Props) {
  const { store, settings, updateSettings } = useApp()
  const { overdue, planned, unscheduled } = taskListSections({
    openTasks: filter(store.openTasks()),
    shown,
    range,
    nowMs,
    completedShown: settings.completedShown,
  })
  const card = (task: Item) => (
    <ItemCard key={itemKey(task)} item={task} selectedKey={selectedKey} nowMs={nowMs} showDate />
  )
  return (
    <aside class="tasks" data-scroll="tasks" aria-label={t('taskListTitle')}>
      <div class="tkh">
        <h2>{t('taskListTitle')}</h2>
        <button
          type="button"
          class="ib"
          data-act="tasks-close"
          aria-label={t('taskListClose')}
          title={t('taskListClose')}
          onClick={onClose}
        >
          <Icon name="x" />
        </button>
      </div>
      {overdue.length > 0 && (
        <section data-section="overdue">
          <div class="shead">
            <h3 class="late">{t('backlogOverdue')}</h3>
            <span class="cnt">{overdue.length}</span>
          </div>
          <div class="bl">{overdue.map(card)}</div>
        </section>
      )}
      <section data-section="planned">
        <div class="shead">
          <h3>{t('taskListPlanned')}</h3>
          <span class="cnt">{planned.length}</span>
        </div>
        <div class="bl">
          {planned.length > 0 ? (
            planned.map(card)
          ) : (
            <div class="empty">{t('taskListPlannedEmpty')}</div>
          )}
        </div>
      </section>
      <section data-section="unscheduled">
        <div class="shead">
          <h3>{t('backlogUnscheduled')}</h3>
          <span class="cnt">{unscheduled.length}</span>
        </div>
        <div class="bl" data-drop="backlog">
          {unscheduled.length > 0 ? (
            unscheduled.map(card)
          ) : (
            <div class="empty">{t('backlogEmpty')}</div>
          )}
        </div>
        <p class="muted hint-line">{t('backlogHint')}</p>
      </section>
      <div class="tko">
        {OPTIONS.map(([key, label]) => (
          <label key={key}>
            <input
              type="checkbox"
              data-k={key}
              checked={settings[key]}
              onChange={(event) => updateSettings({ [key]: event.currentTarget.checked })}
            />
            {t(label)}
          </label>
        ))}
      </div>
    </aside>
  )
}
