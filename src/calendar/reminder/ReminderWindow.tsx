// Das Fenster der Erinnerungen (V40, V77, V139): jede fällige Erinnerung als Karte, die neueste
// zuoberst. Wann etwas fällig ist, meldet Thunderbird.
import { useEffect, useRef, useState } from 'preact/hooks'
import { endsWaiting } from '../../core/assign/assign'
import type { Item, ItemChanges } from '../../core/calendar/types'
import { describeChange } from '../../core/drag/drop-rule'
import { describeWhen } from '../../core/format/format'
import { canComplete, openArea, reminderShifts } from '../../core/reminder/reminder'
import {
  type ReminderFailure,
  reminderMark,
  shownReminders,
  withoutFailed,
} from '../../core/reminder/work'
import { quickShift } from '../../core/shift/quick-shift'
import type { ShiftKey } from '../../core/shift/shift'
import { rowKeyOf } from '../../core/store/calendar-store'
import { itemKey } from '../../core/view-cache/view-cache'
import { type Prepared, useActions } from '../actions'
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
  /** Was zuletzt im Hintergrund gescheitert ist: Die Karte steht wieder da, mit Fehlermeldung */
  failures?: ReminderFailure[]
}

/** Ändert den Eintrag und nimmt seine Karte weg; ohne `changes` wird nur die Erinnerung verworfen */
type Settle = (item: Item, changes: ItemChanges | null, message: string) => void

const NO_FAILURES: ReminderFailure[] = []

export function ReminderWindow({ window: reminders, list, failures, ...shell }: Props) {
  useStoreVersion(shell.store)
  return (
    <AppShell {...shell}>
      <main class="area remwin" aria-label={t('reminderWindowTitle')}>
        <ReminderList reminders={reminders} list={list} failures={failures ?? NO_FAILURES} />
      </main>
    </AppShell>
  )
}

interface ListProps {
  reminders: ReminderServices
  list: Item[]
  failures: ReminderFailure[]
}

function ReminderList({ reminders, list, failures }: ListProps) {
  const actions = useActions()
  /** Karten, die der Klick sofort wegnimmt: Die Arbeit dazu läuft im Hintergrund weiter */
  const [hidden, setHidden] = useState<string[]>([])
  const shown = shownReminders(list, hidden)
  const latest = useRef({ shown, isClosed: false })
  latest.current.shown = shown

  const close = () => {
    if (latest.current.isClosed) return
    latest.current.isClosed = true
    reminders.close()
  }
  // Gescheitert: Die Erinnerung ist noch da, ihre Karte auch, und die Meldung sagt, warum
  useEffect(() => {
    if (failures.length === 0) return
    latest.current.isClosed = false
    setHidden((before) => withoutFailed(before, failures))
    actions.toast(
      failures.map((failure) => t('saveFailed', failure.title, failure.error)).join('\n'),
      { about: failures.map(({ key }) => rowKeyOf(key)), isError: true },
    )
  }, [failures, actions.toast])
  // Leer und nichts mehr rückgängig zu machen: Das Fenster hat nichts mehr zu zeigen
  const isOver = shown.length === 0 && !actions.isToastShown
  useEffect(() => {
    if (isOver) close()
  })

  const settle: Settle = async (item, changes, message) => {
    const prepared = changes ? await actions.prepare(item, changes) : NO_QUESTION
    if (!prepared) return
    const mark = reminderMark(item)
    const isLast = latest.current.shown.every((entry) => reminderMark(entry) === mark)
    setHidden((before) => [...before, mark])
    const outcome = reminders.settle({ item, changes, options: prepared.options })
    // Die letzte Karte: Das Fenster schliesst sofort; auch die Meldung hält es nicht mehr offen
    if (isLast) close()
    const result = await outcome
    if (result.ok && result.saved && changes && !latest.current.isClosed) {
      actions.report(item, changes, result.saved, prepared, message)
    }
  }

  return (
    <div class="body">
      {shown.map((item) => (
        <ReminderCard key={itemKey(item)} item={item} reminders={reminders} settle={settle} />
      ))}
    </div>
  )
}

const NO_QUESTION: Prepared = { options: {}, isNotified: false }

interface CardProps {
  item: Item
  reminders: ReminderServices
  settle: Settle
}

function ReminderCard({ item, reminders, settle }: CardProps) {
  const context = useDraftContext()
  const isTask = item.type === 'task'
  const note = item.descriptionText.trim()

  const shift = (key: ShiftKey) => {
    const changes = quickShift(item, key, context)
    if (Object.keys(changes).length === 0) return
    settle(item, changes, describeChange(item, changes, t))
  }
  const complete = () =>
    settle(item, endsWaiting(item, { isCompleted: true }), t('toastDone', item.title))
  const open = () => {
    reminders.show(item, openArea(item, context.nowMs))
    settle(item, null, '')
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
          onClick={() => settle(item, null, '')}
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
          <button type="button" class="btn pri sm" data-act="done" onClick={complete}>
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
