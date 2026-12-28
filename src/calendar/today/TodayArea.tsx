// Der Bereich Heute (V41, V78, V140): links, was heute ansteht, rechts der gewählte Eintrag.
// Er ist zugleich die Morgenübersicht; von selbst öffnet sich nichts.
import { useCallback, useEffect, useState } from 'preact/hooks'
import { visibleItems } from '../../core/calendar/choice'
import type { Item, MailLink } from '../../core/calendar/types'
import { describeChange } from '../../core/drag/drop-rule'
import {
  describeWhen,
  formatDateLong,
  formatDayTitleShort,
  formatDayWithWeekday,
} from '../../core/format/format'
import { senderName } from '../../core/mail/excerpt'
import { htmlOfText } from '../../core/panel/description'
import { canComplete, reminderShifts } from '../../core/reminder/reminder'
import type { Area } from '../../core/settings/settings'
import { quickShift } from '../../core/shift/quick-shift'
import type { ShiftKey } from '../../core/shift/shift'
import { addMonths, startOfDay, startOfMonth } from '../../core/time/days'
import { addDays } from '../../core/time/week'
import { isOverdue, todayCount, todayGroups, todayRowTime } from '../../core/today/today'
import { itemKey } from '../../core/view-cache/view-cache'
import { useActions } from '../actions'
import { type ShowRequest, t, useApp, useNow } from '../app-context'
import { Toolbar } from '../CalendarApp'
import { Icon } from '../icons'
import { ItemPanel } from '../panel/ItemPanel'
import { useMailAction } from '../panel/MailParts'
import { NoteView } from '../panel/NoteView'
import { useDraftContext, usePanel } from '../panel/panel-context'
import { Checkbox, WaitingMark } from '../plan/items'
import { Sidebar } from '../side/Sidebar'

interface Props {
  area: Area
  onArea(area: Area): void
  /** «Öffnen» der Erinnerung: Dieser Eintrag ist gewählt */
  shown?: ShowRequest | null
  /** Ein Tag der Monatsleiste führt in den Bereich Planen */
  onGoto(dayMs: number): void
}

const DEFAULT_COLOR = '#57606a'
const failed = (error: unknown) => console.error('[Linus-Kalender] Lesen fehlgeschlagen', error)

export function TodayArea({ area, onArea, shown = null, onGoto }: Props) {
  const { store, settings, now } = useApp()
  const nowMs = useNow(now)
  const today = startOfDay(nowMs)
  const tomorrow = addDays(today, 1)
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [monthMs, setMonthMs] = useState(() => startOfMonth(today))
  useEffect(() => {
    if (shown) setSelectedKey(itemKey(shown.ref))
  }, [shown])
  // Gelesen wird für sich: der heutige Tag und was heute abgehakt wurde (V140)
  useEffect(() => {
    store.show(today, tomorrow).catch(failed)
    store.watchDone(today).catch(failed)
  }, [store, today, tomorrow])

  const hidden = settings.hiddenCalendarIds
  const filter = useCallback((list: Item[]) => visibleItems(list, hidden), [hidden])
  const groups = todayGroups(
    {
      items: filter(store.itemsIn(today, tomorrow)),
      openTasks: filter(store.openTasks()),
      doneTasks: filter(store.doneTasks()),
    },
    nowMs,
  )
  const lists: [string, Item[], string][] = [
    ['todayOverdue', groups.overdue, 'late'],
    ['todayTasks', groups.tasks, ''],
    ['todayEvents', groups.events, ''],
    ['todayDone', groups.done, ''],
  ]
  const selected =
    lists.flatMap(([, list]) => list).find((entry) => itemKey(entry) === selectedKey) ?? null

  return (
    <>
      <Toolbar area={area} onArea={onArea} selected={selected}>
        <span class="ttl" data-short={t('todayTitle', formatDayTitleShort(today))}>
          <span class="long">{t('todayTitle', formatDateLong(today))}</span>
        </span>
      </Toolbar>
      <div class="body">
        <Sidebar
          monthMs={monthMs}
          week={null}
          nowMs={nowMs}
          filter={filter}
          onGoto={onGoto}
          onMonthStep={(direction) => setMonthMs((current) => addMonths(current, direction))}
        />
        <div class="hl" data-scroll="today-list">
          {lists.map(
            ([label, list, tone]) =>
              list.length > 0 && (
                <section key={label} data-group={label}>
                  <h3 class={tone}>{t('todayGroupCount', t(label), list.length)}</h3>
                  {settings.dayMonthName && (label === 'todayTasks' || label === 'todayEvents') && (
                    <p class="hday">{formatDayWithWeekday(today)}</p>
                  )}
                  {list.map((entry) => (
                    <Row
                      key={itemKey(entry)}
                      item={entry}
                      nowMs={nowMs}
                      isSelected={itemKey(entry) === selectedKey}
                      onSelect={() => setSelectedKey(itemKey(entry))}
                    />
                  ))}
                </section>
              ),
          )}
          {todayCount(groups) === 0 && <div class="emp">{t('todayEmpty')}</div>}
        </div>
        <div class="hd" data-scroll="today-detail">
          {selected ? (
            <Detail key={itemKey(selected)} item={selected} nowMs={nowMs} />
          ) : (
            <div class="emp">{t('todayHint')}</div>
          )}
        </div>
        <ItemPanel filter={filter} />
      </div>
    </>
  )
}

function CalendarName({ item }: { item: Item }) {
  const { store } = useApp()
  const calendar = store.calendar(item.calendarId)
  return (
    <span class="calname" style={{ '--c': calendar?.color || DEFAULT_COLOR }}>
      <span class="dot" />
      {calendar?.name ?? item.calendarId}
    </span>
  )
}

interface RowProps {
  item: Item
  nowMs: number
  isSelected: boolean
  onSelect(): void
}

function Row({ item, nowMs, isSelected, onSelect }: RowProps) {
  const isLate = isOverdue(item, nowMs)
  // Eine heutige Aufgabe, deren Uhrzeit vorbei ist, trägt den Vermerk; frühere stehen unter «Überfällig»
  const isLateToday = isLate && startOfDay(item.startMs ?? nowMs) === startOfDay(nowMs)
  return (
    <div
      class={`hrow${item.isCompleted ? ' done' : ''}`}
      data-id={item.id}
      aria-current={isSelected ? 'true' : undefined}
    >
      <button type="button" class="hsel" data-act="select" onClick={onSelect}>
        <span class="kic">
          <Icon name={item.type === 'task' ? 'task' : 'cal'} />
        </span>
        <span class="ct">
          <span class="ttl">{item.title}</span>
          <span class="sub">
            <span class={`tm${isLate ? ' late' : ''}`}>
              {todayRowTime(item, nowMs, t) + (isLateToday ? t('todayOverdueMark') : '')}
            </span>
            <CalendarName item={item} />
            <WaitingMark item={item} withText />
          </span>
        </span>
      </button>
      <Checkbox item={item} />
    </div>
  )
}

function Detail({ item, nowMs }: { item: Item; nowMs: number }) {
  const actions = useActions()
  const panel = usePanel()
  const context = useDraftContext()
  const isTask = item.type === 'task'
  const isLate = isOverdue(item, nowMs)
  const note = item.descriptionText.trim()
  const shift = (key: ShiftKey) => {
    const changes = quickShift(item, key, context)
    if (Object.keys(changes).length === 0) return
    void actions.change(item, changes, describeChange(item, changes, t))
  }
  return (
    <>
      <span class="kind">
        <Icon name={isTask ? 'task' : 'cal'} />
        {`${t(isTask ? 'typeTask' : 'typeEvent')} · `}
        <CalendarName item={item} />
      </span>
      <h2 class={item.isCompleted ? 'done' : ''}>{item.title}</h2>
      <div class={`when ${isLate ? 'late' : 'muted'}`}>
        <Icon name="clock" />
        {` ${describeWhen(item, t)}${isLate ? t('todayOverdueMark') : ''}`}
      </div>
      <WaitingMark item={item} withText />
      <div class="acts">
        {isTask && !item.isReadOnly && (
          <button
            type="button"
            class="btn pri"
            data-act="done"
            onClick={() => void actions.toggleDone(item)}
          >
            <Icon name="check" />
            {t(canComplete(item) ? 'taskDone' : 'taskReopen')}
          </button>
        )}
        {reminderShifts(item, context, t).map(({ key, label }) => (
          <button
            key={key}
            type="button"
            class="btn"
            data-act={`shift-${key}`}
            onClick={() => shift(key)}
          >
            {label}
          </button>
        ))}
        <button type="button" class="btn" data-act="edit" onClick={() => panel.openItem(item)}>
          {t(item.isReadOnly ? 'todayShow' : 'todayEdit')}
        </button>
      </div>
      {note && (
        <>
          <h3>{t('todayNote')}</h3>
          <NoteView part="note" html={item.descriptionHtml || htmlOfText(note)} />
        </>
      )}
      {item.mail && (
        <>
          <h3>{t('todayMail')}</h3>
          <OriginalMail link={item.mail} />
        </>
      )}
    </>
  )
}

/** Die Mail, aus der der Eintrag entstand: der gespeicherte Auszug, gesucht wird erst beim Klick */
function OriginalMail({ link }: { link: MailLink }) {
  const { run, note } = useMailAction(link.messageId)
  const { excerpt } = link
  const names = excerpt?.attachments.join(', ') ?? ''
  return (
    <div class="nt" data-part="mail">
      {excerpt && (
        <>
          <b>{excerpt.subject}</b>
          <div class="muted from" title={excerpt.from}>
            {`${senderName(excerpt.from)} · ${formatDateLong(excerpt.sentMs)}`}
          </div>
          {excerpt.text && <div class="mailbody">{excerpt.text}</div>}
          {names && (
            <div class="muted" data-note="attachments">
              <Icon name="clip" />
              {` ${names}`}
            </div>
          )}
        </>
      )}
      <div class="acts">
        <button type="button" class="btn sm" data-act="mail-reply" onClick={run('reply')}>
          <Icon name="reply" />
          {t('mailReply')}
        </button>
        <button type="button" class="btn sm" data-act="mail-forward" onClick={run('forward')}>
          <Icon name="fwd" />
          {t('mailForward')}
        </button>
        <button type="button" class="btn sm" data-act="mail-open" onClick={run('open')}>
          <Icon name="mail" />
          {t('mailOpen')}
        </button>
        <button type="button" class="btn sm" data-act="mail-show" onClick={run('show')}>
          <Icon name="folder" />
          {t('mailShow')}
        </button>
        {note}
      </div>
    </div>
  )
}
