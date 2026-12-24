// Aufgabenliste der Seitenleiste: überfällige und ungeplante Aufgaben.
import type { Item } from '../../core/calendar/types'
import { isOverdue } from '../../core/layout/day-list'
import { itemKey } from '../../core/view-cache/view-cache'
import { t } from '../app-context'
import { ItemCard } from '../plan/ItemCard'

interface Props {
  /** Alle offenen Aufgaben, die gezeigt werden dürfen */
  tasks: Item[]
  nowMs: number
  selectedKey: string | null
}

const byTitle = (a: Item, b: Item) => a.title.localeCompare(b.title)

export function Backlog({ tasks, nowMs, selectedKey }: Props) {
  const overdue = tasks
    .filter((task) => isOverdue(task, nowMs))
    .sort((a, b) => (a.startMs ?? 0) - (b.startMs ?? 0) || byTitle(a, b))
  const unscheduled = tasks
    .filter((task) => task.startMs === null && !task.isCompleted)
    .sort(byTitle)
  const card = (task: Item) => (
    <ItemCard key={itemKey(task)} item={task} selectedKey={selectedKey} nowMs={nowMs} showDate />
  )
  return (
    <>
      {overdue.length > 0 && (
        <section data-section="overdue">
          <div class="shead">
            <h3 class="late">{t('backlogOverdue')}</h3>
            <span class="cnt">{overdue.length}</span>
          </div>
          <div class="bl">{overdue.map(card)}</div>
        </section>
      )}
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
    </>
  )
}
