// Seitenleiste: Monatsleiste, im Bereich Planen die Aufgabenliste, darunter die Kalender.
import type { ComponentChildren } from 'preact'
import type { Item } from '../../core/calendar/types'
import { useApp } from '../app-context'
import { Backlog } from './Backlog'
import { Calendars } from './Calendars'
import { MiniMonths } from './MiniMonths'

interface Props {
  monthMs: number
  week: { startMs: number; endMs: number } | null
  nowMs: number
  selectedKey: string | null
  withBacklog: boolean
  filter(items: Item[]): Item[]
  onGoto(dayMs: number): void
  onMonthStep(direction: number): void
  children?: ComponentChildren
}

export function Sidebar({ withBacklog, selectedKey, children, ...mini }: Props) {
  const { store, settings } = useApp()
  if (!settings.sidebarShown) return null
  return (
    <aside class="side" data-scroll="side">
      <MiniMonths {...mini} />
      {withBacklog && (
        <Backlog
          tasks={mini.filter(store.openTasks())}
          nowMs={mini.nowMs}
          selectedKey={selectedKey}
        />
      )}
      <Calendars />
      {children}
    </aside>
  )
}
