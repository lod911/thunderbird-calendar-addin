// Seitenleiste: Monatsleiste, darunter die Kalender. Die Aufgabenliste steht rechts (K8.4).
import type { ComponentChildren } from 'preact'
import type { Item } from '../../core/calendar/types'
import { useApp } from '../app-context'
import { Calendars } from './Calendars'
import { MiniMonths } from './MiniMonths'

interface Props {
  monthMs: number
  week: { startMs: number; endMs: number } | null
  nowMs: number
  filter(items: Item[]): Item[]
  onGoto(dayMs: number): void
  onMonthStep(direction: number): void
  children?: ComponentChildren
}

export function Sidebar({ children, ...mini }: Props) {
  const { settings } = useApp()
  if (!settings.sidebarShown) return null
  return (
    <aside class="side" data-scroll="side">
      <MiniMonths {...mini} />
      <Calendars />
      {children}
    </aside>
  )
}
