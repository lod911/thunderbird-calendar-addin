// Rechtsklick auf eine freie Stelle im Bereich Planen: «Neuer Termin …» und «Neue Aufgabe …»
// an dieser Stelle. An einem Eintrag gilt dessen eigenes Menü.
import { useEffect, useRef, useState } from 'preact/hooks'
import { writableCalendars } from '../../core/calendar/choice'
import type { ItemType } from '../../core/calendar/types'
import { type Spot, spotLabel, spotMinute, spotTimes } from '../../core/panel/spot'
import { parseIsoDate } from '../../core/time/days'
import { t } from '../app-context'
import type { IconName } from '../icon-paths'
import { useDraftContext, usePanel } from '../panel/panel-context'
import { HOUR_PX } from '../plan/items'
import { type PopGroup, PopMenu } from './PopMenu'

interface Opened {
  spot: Spot
  x: number
  y: number
}

interface NewCommand {
  id: string
  type: ItemType
}

/** Die Stelle unter dem Mauszeiger; `null`, wenn dort kein Tag liegt */
function spotAt(target: Element, y: number): Spot | null {
  const zone = target.closest<HTMLElement>('[data-drop][data-date]')
  if (!zone?.dataset.date) return null
  const dayMs = parseIsoDate(zone.dataset.date)
  if (zone.dataset.drop === 'allday') return { kind: 'allDay', dayMs }
  if (zone.dataset.drop !== 'time') return { kind: 'day', dayMs }
  const minute = ((y - zone.getBoundingClientRect().top) / HOUR_PX) * 60
  return { kind: 'time', dayMs, minute: spotMinute(minute) }
}

/** Hört im Bereich Planen auf Rechtsklicks neben den Einträgen und liefert das offene Menü */
export function useSpotMenu() {
  const [opened, setOpened] = useState<Opened | null>(null)
  const panel = usePanel()
  const context = useDraftContext()
  const calendars = useRef(context.calendars)
  calendars.current = context.calendars

  useEffect(() => {
    const onContextMenu = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target : null
      // Einträge haben ihr eigenes Menü; Seitenleiste, Feld und Dialoge sind nicht der Kalender
      if (!target || target.closest('[data-key], .side, .panel, .tasks, [role="dialog"], .ctx')) {
        return
      }
      if (!target.closest('.area[data-area="plan"] .body')) return
      const spot = spotAt(target, event.clientY)
      if (!spot) return
      const canEvent = writableCalendars(calendars.current, 'event').length > 0
      const canTask = writableCalendars(calendars.current, 'task').length > 0
      if (!canEvent && !canTask) return
      event.preventDefault()
      setOpened({ spot, x: event.clientX, y: event.clientY })
    }
    document.addEventListener('contextmenu', onContextMenu)
    return () => document.removeEventListener('contextmenu', onContextMenu)
  }, [])

  if (!opened) return null
  const entry = (type: ItemType, label: string, icon: IconName) => ({
    command: { id: `new-${type}`, type },
    label: t(label),
    icon,
  })
  const groups: PopGroup<NewCommand>[] = [
    {
      entries: [
        ...(writableCalendars(context.calendars, 'event').length > 0
          ? [entry('event', 'commandNewEvent', 'plus')]
          : []),
        ...(writableCalendars(context.calendars, 'task').length > 0
          ? [entry('task', 'commandNewTask', 'task')]
          : []),
      ],
    },
  ]
  return (
    <PopMenu
      title={spotLabel(opened.spot, t)}
      groups={groups}
      x={opened.x}
      y={opened.y}
      onClose={() => setOpened(null)}
      onRun={({ type }) => panel.openNew(type, spotTimes(type, opened.spot, context))}
    />
  )
}
