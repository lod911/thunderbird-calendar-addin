// Die Seitenleiste des Tabs «Linus-Aufgaben»: Ansichten mit Zählern, Kalender, «Fällig im
// Zeitraum» und Merkmale.
import type { Calendar } from '../../core/calendar/types'
import { formatDayNumeric } from '../../core/format/format'
import { flagLabel, sideViewLabel } from '../../core/tasks/table'
import { FLAGS, SIDE_VIEWS, type SideChoice, type SideView } from '../../core/tasks/task-view'
import { parseIsoDate } from '../../core/time/days'
import { t } from '../app-context'
import type { IconName } from '../icon-paths'
import { Icon } from '../icons'

const VIEW_ICONS: Record<SideView, IconName> = {
  all: 'list',
  open: 'task',
  today: 'today',
  week: 'week',
  late: 'warn',
  nodate: 'clear',
  wait: 'wait',
  done: 'check',
}

interface Props {
  side: SideChoice
  /** Die Kalender, die Aufgaben führen */
  calendars: Calendar[]
  counts: Record<SideView, number>
  onSide(side: SideChoice): void
  /** Öffnet das Overlay mit den Monaten */
  onPickRange(): void
}

const toggled = <T,>(list: T[], entry: T): T[] =>
  list.includes(entry) ? list.filter((other) => other !== entry) : [...list, entry]

export function TaskSide({ side, calendars, counts, onSide, onPickRange }: Props) {
  const day = (field: 'from' | 'to') => {
    const value = side[field]
    const text = value ? formatDayNumeric(parseIsoDate(value)) : t('tasksRangeAny')
    return (
      <>
        <span>{t(field === 'from' ? 'tasksRangeFrom' : 'tasksRangeTo')}</span>
        <button
          type="button"
          class={`day${value ? '' : ' none'}`}
          data-range={field}
          aria-haspopup="dialog"
          aria-label={t(field === 'from' ? 'tasksRangeFromLabel' : 'tasksRangeToLabel', text)}
          onClick={onPickRange}
        >
          <span>{text}</span>
          <Icon name="cal" />
        </button>
        {value ? (
          <button
            type="button"
            class="ib"
            data-clear={field}
            aria-label={t(field === 'from' ? 'tasksRangeClearFrom' : 'tasksRangeClearTo')}
            title={t(field === 'from' ? 'tasksRangeClearFrom' : 'tasksRangeClearTo')}
            onClick={() => onSide({ ...side, [field]: '' })}
          >
            <Icon name="x" />
          </button>
        ) : (
          <span />
        )}
      </>
    )
  }

  return (
    <aside class="tside" aria-label={t('tasksSideLabel')}>
      <h2>{t('tasksViews')}</h2>
      {SIDE_VIEWS.map((view) => (
        <button
          key={view}
          type="button"
          class="tview"
          data-view={view}
          aria-pressed={side.view === view}
          onClick={() => onSide({ ...side, view })}
        >
          <Icon name={VIEW_ICONS[view]} />
          <span>{sideViewLabel(view, t)}</span>
          <span class={`n${view === 'late' && counts.late > 0 ? ' bad' : ''}`}>{counts[view]}</span>
        </button>
      ))}
      <h2>{t('calendarsTitle')}</h2>
      {calendars.map((calendar) => (
        <label key={calendar.id} class="tchk" data-calendar={calendar.id}>
          <input
            type="checkbox"
            checked={!side.hiddenCalendarIds.includes(calendar.id)}
            onChange={() =>
              onSide({ ...side, hiddenCalendarIds: toggled(side.hiddenCalendarIds, calendar.id) })
            }
          />
          <span class="tdot" style={{ background: calendar.color }} />
          <span class="nm">{calendar.name}</span>
        </label>
      ))}
      <h2>{t('tasksRange')}</h2>
      <div class="trng">
        {day('from')}
        {day('to')}
      </div>
      <h2>{t('tasksFlags')}</h2>
      {FLAGS.map((flag) => (
        <label key={flag} class="tchk" data-flag={flag}>
          <input
            type="checkbox"
            checked={side.flags.includes(flag)}
            onChange={() => {
              // In der Reihenfolge der Leiste, gleich in welcher sie angekreuzt wurden
              const flags = toggled(side.flags, flag)
              onSide({ ...side, flags: FLAGS.filter((entry) => flags.includes(entry)) })
            }}
          />
          <span class="nm">{flagLabel(flag, t)}</span>
        </label>
      ))}
    </aside>
  )
}
