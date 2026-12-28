// Führt einen Befehl am Eintrag aus: im Rechtsklick-Menü (V36) und im Befehlsmenü (V168).
import type { Item } from '../../core/calendar/types'
import { describeChange } from '../../core/drag/drop-rule'
import { describeWhen } from '../../core/format/format'
import { conversionOf, type ItemCommand } from '../../core/menu/item-menu'
import { quickShift } from '../../core/shift/quick-shift'
import { useActions } from '../actions'
import { t, useApp } from '../app-context'
import { useLinkedActions } from '../linked/linked-actions'
import { useDraftContext, usePanel } from '../panel/panel-context'

/**
 * @param onEdit «Bearbeiten …» und «Anzeigen …» öffnen das seitliche Feld
 * @param showInCalendar nur im Tab der Aufgaben: holt den Kalender-Tab nach vorn
 */
export function useItemCommand(
  onEdit: (item: Item) => void,
  showInCalendar?: (item: Item) => void,
) {
  const actions = useActions()
  const linked = useLinkedActions()
  const context = useDraftContext()
  const panel = usePanel()
  const { store } = useApp()
  /** Ein Vorkommen lässt sich nicht allein umwandeln oder umziehen: Es trifft alle (V120, V130) */
  const scopeOf = (item: Item) => (item.recurrenceId === null ? '' : t('toastAllOccurrences'))

  return {
    run(item: Item, command: ItemCommand): void {
      if (command.id === 'edit') {
        onEdit(item)
        return
      }
      if (command.id === 'showInCalendar') {
        showInCalendar?.(item)
        return
      }
      if (command.id === 'duplicate') return void panel.openDuplicate(item)
      if (command.id === 'delete') return void linked.removeAsked(item)
      if (command.id === 'toggle') return void actions.toggleDone(item)
      if (command.id === 'shift') {
        const changes = quickShift(item, command.key, context)
        if (Object.keys(changes).length === 0) return
        return void actions.change(item, changes, describeChange(item, changes, t))
      }
      const { target, changes } = conversionOf(item, context)
      void actions.move(
        item,
        target,
        changes,
        (entry) =>
          t(
            command.type === 'task' ? 'toastToTask' : 'toastToEvent',
            entry.title,
            describeWhen(entry, t),
          ) + scopeOf(item),
      )
    },
    /** «In Kalender «Name» verschieben» */
    moveTo(item: Item, calendarId: string): void {
      const name = store.calendar(calendarId)?.name ?? ''
      void actions.move(
        item,
        { calendarId },
        {},
        () => t('toastCalendarChanged', name) + scopeOf(item),
      )
    },
  }
}
