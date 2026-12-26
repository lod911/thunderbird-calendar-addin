// Der Tab «Linus-Aufgaben»: dieselbe Hülle wie der Kalender-Tab, darin die Tabelle der Aufgaben.
import { useState } from 'preact/hooks'
import type { Item } from '../../core/calendar/types'
import type { MenuRequest } from '../../core/commands/request'
import type { TaskView } from '../../core/tasks/task-view'
import type { ShowRequest } from '../app-context'
import { AppShell, type ShellProps } from '../CalendarApp'
import { TasksArea } from './TasksArea'

interface Props extends ShellProps {
  /** Die gemerkte Ansicht: Mit ihr beginnt der Tab */
  view: TaskView
  /** Jede Änderung an der Ansicht, zum Merken */
  onViewChange(view: TaskView): void
  showInCalendar(task: Item): void
  /** Das Kürzel für das Befehlsmenü wurde ausserhalb der Seite gedrückt */
  menuRequest?: MenuRequest | null
  /** Eine Aufgabe, die ein anderes Linus-Add-in zeigen will (K12.15) */
  shown?: ShowRequest | null
}

export function TasksApp({
  view: start,
  onViewChange,
  showInCalendar,
  menuRequest = null,
  shown = null,
  ...shell
}: Props) {
  const [view, setView] = useState(start)
  const change = (next: TaskView) => {
    setView(next)
    onViewChange(next)
  }
  return (
    <AppShell {...shell}>
      <main class="area tka" data-area="tasks">
        <TasksArea
          view={view}
          onView={change}
          showInCalendar={showInCalendar}
          menuRequest={menuRequest}
          shown={shown}
        />
      </main>
    </AppShell>
  )
}
