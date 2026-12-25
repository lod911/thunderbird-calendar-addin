// Das Fenster der Erinnerungen (V40, V77, V139): jede fällige Erinnerung als Karte, die neueste
// zuoberst. Wann etwas fällig ist, meldet Thunderbird.
import { useEffect } from 'preact/hooks'
import type { Item } from '../../core/calendar/types'
import { describeChange } from '../../core/drag/drop-rule'
import { describeWhen } from '../../core/format/format'
import { canComplete, openArea, reminderShifts } from '../../core/reminder/reminder'
import { quickShift } from '../../core/shift/quick-shift'
import type { ShiftKey } from '../../core/shift/shift'
import { itemKey } from '../../core/view-cache/view-cache'
import { useActions } from '../actions'
import { type ReminderServices, t, useStoreVersion } from '../app-context'
import { AppShell, type ShellProps } from '../CalendarApp'
import { Icon } from '../icons'
import { MailQuote } from '../panel/MailParts'
import { useDraftContext } from '../panel/panel-context'
import { WaitingMark } from '../plan/items'
import '../calendar.css'

interface Props extends ShellProps {
  window: ReminderServices
  /** Die fälligen Erinnerungen, die neueste zuoberst */
  list: Item[]
}

export function ReminderWindow({ window: reminders, list, ...shell }: Props) {
  useStoreVersion(shell.store)
  return (
    <AppShell {...shell}>
      <main class="area remwin" aria-label={t('reminderWindowTitle')}>
        <ReminderList reminders={reminders} list={list} />
      </main>
    </AppShell>
  )
}

function ReminderList({ reminders, list }: { reminders: ReminderServices; list: Item[] }) {
  const actions = useActions()
  // Leer und nichts mehr rückgängig zu machen: Das Fenster hat nichts mehr zu zeigen
  const isOver = list.length === 0 && !actions.isToastShown
  useEffect(() => {
    if (isOver) reminders.close()
  }, [isOver, reminders])
  return (
    <div class="body">
      {list.map((item) => (
        <ReminderCard key={itemKey(item)} item={item} reminders={reminders} />
      ))}
    </div>
  )
}

function ReminderCard({ item, reminders }: { item: Item; reminders: ReminderServices }) {
  const actions = useActions()
  const context = useDraftContext()
  const isTask = item.type === 'task'
  const note = item.descriptionText.trim()

  /** Thunderbird nimmt die Erinnerung nach einer Änderung selbst weg; hier nur zur Sicherheit */
  const settle = async (change: Promise<boolean>) => {
    if (await change) await reminders.dismiss(item)
  }
  const shift = (key: ShiftKey) => {
    const changes = quickShift(item, key, context)
    if (Object.keys(changes).length === 0) return
    void settle(actions.change(item, changes, describeChange(item, changes, t)))
  }
  const open = () => {
    reminders.show(item, openArea(item, context.nowMs))
    void reminders.dismiss(item)
  }

  return (
    <article class="rem" data-item={itemKey(item)}>
      <div class="rh">
        <Icon name="bell" />
        <span>{`${t('reminderWindowTitle')} · `}</span>
        <Icon name={isTask ? 'task' : 'cal'} />
        <span>{t(isTask ? 'typeTask' : 'typeEvent')}</span>
        <span class="grow" />
        <button
          type="button"
          class="ib"
          data-act="dismiss"
          aria-label={t('reminderDismiss')}
          title={t('reminderDismiss')}
          onClick={() => void reminders.dismiss(item)}
        >
          <Icon name="x" />
        </button>
      </div>
      <b class="rt">{item.title}</b>
      <div class="tm">{describeWhen(item, t)}</div>
      <WaitingMark item={item} withText />
      {note && <div class="rn">{note}</div>}
      {item.mail && <MailQuote link={item.mail} />}
      <div class="acts">
        {canComplete(item) && (
          <button
            type="button"
            class="btn pri sm"
            data-act="done"
            onClick={() => void settle(actions.toggleDone(item))}
          >
            <Icon name="check" />
            {t('taskDone')}
          </button>
        )}
        {reminderShifts(item, context, t).map(({ key, label }) => (
          <button
            key={key}
            type="button"
            class="btn sm"
            data-act={`shift-${key}`}
            onClick={() => shift(key)}
          >
            {label}
          </button>
        ))}
        <button type="button" class="btn sm" data-act="open" onClick={open}>
          {t('reminderOpen')}
        </button>
      </div>
    </article>
  )
}
