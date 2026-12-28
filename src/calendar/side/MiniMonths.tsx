// Monatsleiste: ein bis vier Monate, jeder Tag nach der Zahl seiner Termine gefärbt (E17).
import { Fragment } from 'preact'
import { useEffect, useMemo } from 'preact/hooks'
import type { Item } from '../../core/calendar/types'
import { formatMonthTitle, WEEKDAYS_SHORT } from '../../core/format/format'
import { densityLevel, eventCount, miniMonthCells } from '../../core/layout/mini-month'
import { MAX_MINI_MONTHS, MIN_MINI_MONTHS } from '../../core/settings/settings'
import { addMonths, isoDate, isoWeek, isSameDay, startOfMonth } from '../../core/time/days'
import { startOfWeek } from '../../core/time/week'
import { t, useApp } from '../app-context'
import { Icon } from '../icons'

const HEAD = [1, 2, 3, 4, 5, 6, 0].map((day) => WEEKDAYS_SHORT[day] ?? '')
const LEVEL_CLASS = ['', ' h1', ' h2'] as const

interface Props {
  /** Ein Tag des ersten gezeigten Monats */
  monthMs: number
  /** Die gezeigte Woche; `null`, wenn die Ansicht keine einzelne Woche zeigt */
  week: { startMs: number; endMs: number } | null
  nowMs: number
  /** Blendet Einträge aus, etwa die ausgeblendeter Kalender */
  filter(items: Item[]): Item[]
  onGoto(dayMs: number): void
  onMonthStep(direction: number): void
}

export function MiniMonths({ monthMs, week, nowMs, filter, onGoto, onMonthStep }: Props) {
  const { store, settings, updateSettings } = useApp()
  const count = settings.miniMonths
  const first = startOfMonth(monthMs)
  const startMs = startOfWeek(first)
  const endMs = addMonths(first, count)

  useEffect(() => {
    store.preload(startMs, endMs).catch((error: unknown) => {
      console.error('[Linus-Kalender] Lesen für die Monatsleiste fehlgeschlagen', error)
    })
  }, [store, startMs, endMs])

  const items = useMemo(
    () => filter(store.itemsIn(startMs, endMs)),
    [store, store.version, startMs, endMs, filter],
  )
  const setCount = (next: number) => updateSettings({ miniMonths: next })

  return (
    <div class="mini" data-drop="mini">
      <div class="mh">
        <button
          type="button"
          class="ib"
          aria-label={t('miniPrevious')}
          title={t('miniPrevious')}
          onClick={() => onMonthStep(-1)}
        >
          <Icon name="left" />
        </button>
        <b>{formatMonthTitle(first)}</b>
        <button
          type="button"
          class="ib"
          aria-label={t('miniNext')}
          title={t('miniNext')}
          onClick={() => onMonthStep(1)}
        >
          <Icon name="right" />
        </button>
      </div>
      {Array.from({ length: count }, (_, index) => addMonths(first, index)).map((month, index) => (
        <MiniMonth
          key={month}
          monthMs={month}
          withTitle={index > 0}
          withWeeks={settings.miniWeekNumbers}
          showNeighbours={count === 1}
          items={items}
          week={week}
          nowMs={nowMs}
          onGoto={onGoto}
        />
      ))}
      <div class="leg">
        <span>
          <i />
          {t('legendNone')}
        </span>
        <span>
          <i class="h1" />
          {t('legendFew')}
        </span>
        <span>
          <i class="h2" />
          {t('legendMany')}
        </span>
        <span class="mn">
          {t('miniMonthsLabel')}
          <button
            type="button"
            class="btn sm"
            aria-label={t('miniFewer')}
            title={t('miniFewer')}
            disabled={count <= MIN_MINI_MONTHS}
            onClick={() => setCount(count - 1)}
          >
            −
          </button>
          <button
            type="button"
            class="btn sm"
            aria-label={t('miniMore')}
            title={t('miniMore')}
            disabled={count >= MAX_MINI_MONTHS}
            onClick={() => setCount(count + 1)}
          >
            +
          </button>
        </span>
      </div>
    </div>
  )
}

interface MonthProps {
  monthMs: number
  withTitle: boolean
  /** Links neben jeder Woche ihre Nummer */
  withWeeks: boolean
  showNeighbours: boolean
  items: Item[]
  week: Props['week']
  nowMs: number
  onGoto(dayMs: number): void
}

function MiniMonth({
  monthMs,
  withTitle,
  withWeeks,
  showNeighbours,
  items,
  week,
  nowMs,
  onGoto,
}: MonthProps) {
  const cells = useMemo(
    () =>
      miniMonthCells(monthMs, showNeighbours).map(
        (cell) => cell && { ...cell, events: eventCount(items, cell.dayMs) },
      ),
    [monthMs, showNeighbours, items],
  )
  return (
    <>
      {withTitle && <div class="mt">{formatMonthTitle(monthMs)}</div>}
      <div class={`mg${withWeeks ? ' wks' : ''}`}>
        {withWeeks && <span />}
        {HEAD.map((name) => (
          <span key={name} class="mw">
            {name}
          </span>
        ))}
        {cells.map((cell, index) => {
          const shown = index % 7 === 0 && cells.slice(index, index + 7).find(Boolean)
          const number = shown ? isoWeek(shown.dayMs) : ''
          const weekNumber = withWeeks && index % 7 === 0 && (
            <span
              class={shown ? 'kw' : undefined}
              title={shown ? t('miniWeek', number) : undefined}
            >
              {number}
            </span>
          )
          if (!cell) {
            return (
              <Fragment key={`leer-${index}`}>
                {weekNumber}
                <span />
              </Fragment>
            )
          }
          const { dayMs, isOther, events } = cell
          const inWeek = week !== null && dayMs >= week.startMs && dayMs < week.endMs
          return (
            <Fragment key={dayMs}>
              {weekNumber}
              <button
                type="button"
                class={`md${isOther ? ' o' : ''}${isSameDay(dayMs, nowMs) ? ' t' : ''}${
                  inWeek ? ' w' : ''
                }${LEVEL_CLASS[densityLevel(events)]}`}
                data-drop="miniday"
                data-date={isoDate(dayMs)}
                title={t(events === 1 ? 'countEvent' : 'countEvents', events)}
                onClick={() => onGoto(dayMs)}
              >
                {new Date(dayMs).getDate()}
              </button>
            </Fragment>
          )
        })}
      </div>
    </>
  )
}
