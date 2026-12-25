// Dialog «Wiederholung» (K8.5): die eigene Regel einer Serie. Er ändert nur den Entwurf im
// seitlichen Feld; gespeichert wird dort.
import { useRef, useState } from 'preact/hooks'
import {
  describeRule,
  FREQUENCIES,
  type Frequency,
  MAX_COUNT,
  MAX_INTERVAL,
  monthlyChoices,
  positionLabel,
  type RepeatRule,
  rule as ruleWith,
  tidyRule,
} from '../../core/calendar/repeat-rule'
import { MONTHS, WEEKDAYS_SHORT } from '../../core/format/format'
import { addMonths, isoDate, parseIsoDate, startOfDay } from '../../core/time/days'
import { t } from '../app-context'
import { useDialog } from '../feedback/use-dialog'

interface Props {
  rule: RepeatRule | null
  /** Die Serie trägt eine Regel aus Thunderbird, die sich hier nicht abbilden lässt */
  isKept: boolean
  /** Der Beginn des Eintrags: Von ihm kommen Wochentag, Tag des Monats und Monat */
  startMs: number
  onApply(rule: RepeatRule | null): void
  onClose(): void
}

const FREQUENCY_LABELS: Record<Frequency, string> = {
  daily: 'repeatDaily',
  weekly: 'repeatWeekly',
  monthly: 'repeatMonthly',
  yearly: 'repeatYearly',
}
/** Einheit hinter «Alle n»: Einzahl und Mehrzahl */
const UNITS: Record<Frequency, [string, string]> = {
  daily: ['repeatUnitDay', 'repeatUnitDays'],
  weekly: ['repeatUnitWeek', 'repeatUnitWeeks'],
  monthly: ['repeatUnitMonth', 'repeatUnitMonths'],
  yearly: ['repeatUnitYear', 'repeatUnitYears'],
}
/** Montag zuerst, Sonntag zuletzt; die Zahlen wie bei `Date.getDay()` */
const WEEK = [1, 2, 3, 4, 5, 6, 0]
const DEFAULT_COUNT = 10

const numberOf = (event: Event) => Number((event.target as HTMLInputElement).value)

export function RepeatDialog({ rule, isKept, startMs, onApply, onClose }: Props) {
  const dialog = useRef<HTMLDivElement>(null)
  const [value, setValue] = useState<RepeatRule | null>(rule)
  // Was beim Wechsel zwischen den Arten des Endes wieder erscheint
  const [until, setUntil] = useState(
    rule?.end.kind === 'until' ? rule.end.untilMs : startOfDay(addMonths(startMs, 3)),
  )
  const [count, setCount] = useState(rule?.end.kind === 'count' ? rule.end.count : DEFAULT_COUNT)
  const onKeyDown = useDialog(dialog, onClose)
  const start = new Date(startMs)
  const startDay = start.getDay()
  const change = (fields: Partial<RepeatRule>) =>
    setValue((current) => ruleWith({ ...current, ...fields }))
  const tidy = value && tidyRule(value, startMs)
  const days = tidy && tidy.weekdays.length > 0 ? tidy.weekdays : [startDay]
  const toggleDay = (day: number) =>
    change({
      weekdays: days.includes(day) ? days.filter((other) => other !== day) : [...days, day],
    })
  const isYearly = tidy?.frequency === 'yearly'
  const byLabel = (position: number | null) => {
    const month = MONTHS[start.getMonth()] ?? ''
    if (position === null) {
      return t(isYearly ? 'repeatByDate' : 'repeatByDay', start.getDate(), month)
    }
    const which = positionLabel(position, startMs, t)
    return t(isYearly ? 'repeatByWeekdayIn' : 'repeatByWeekday', which, month)
  }
  const endKind = tidy?.end.kind ?? 'never'

  return (
    <div
      class="scrim"
      role="presentation"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        class="dlg rpt"
        role="dialog"
        aria-modal="true"
        aria-labelledby="repeat-title"
        tabIndex={-1}
        ref={dialog}
        onKeyDown={onKeyDown}
      >
        <h2 id="repeat-title">{t('repeatDialogTitle')}</h2>
        {isKept && (
          <p class="muted" data-note="repeat-kept">
            {t('repeatKeptNote')}
          </p>
        )}
        {/* biome-ignore lint/a11y/useSemanticElements: Knopfgruppe, kein Formular */}
        <div class="seg" role="group" aria-label={t('repeatDialogTitle')}>
          <button
            type="button"
            data-frequency="none"
            aria-pressed={tidy === null}
            onClick={() => setValue(null)}
          >
            {t('repeatNone')}
          </button>
          {FREQUENCIES.map((frequency) => (
            <button
              key={frequency}
              type="button"
              data-frequency={frequency}
              aria-pressed={tidy?.frequency === frequency}
              onClick={() => change({ frequency })}
            >
              {t(FREQUENCY_LABELS[frequency])}
            </button>
          ))}
        </div>
        {tidy && (
          <>
            <label class="rrow">
              {t('repeatEvery')}
              <input
                type="number"
                data-f="interval"
                min={1}
                max={MAX_INTERVAL}
                value={tidy.interval}
                onInput={(event) => change({ interval: numberOf(event) })}
              />
              {t(UNITS[tidy.frequency][tidy.interval === 1 ? 0 : 1])}
            </label>
            {tidy.frequency === 'weekly' && (
              <div class="rrow">
                <span id="repeat-days">{t('repeatOnThese')}</span>
                {/* biome-ignore lint/a11y/useSemanticElements: Knopfgruppe, kein Formular */}
                <div class="seg days" role="group" aria-labelledby="repeat-days">
                  {WEEK.map((day) => (
                    <button
                      key={day}
                      type="button"
                      data-day={day}
                      aria-pressed={days.includes(day)}
                      // Der Wochentag des Beginns gehört immer dazu
                      disabled={day === startDay}
                      title={day === startDay ? t('repeatStartDayHint') : undefined}
                      onClick={() => toggleDay(day)}
                    >
                      {WEEKDAYS_SHORT[day]}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {(tidy.frequency === 'monthly' || isYearly) && (
              <div class="opts" role="radiogroup" aria-label={t('repeatByLabel')}>
                {monthlyChoices(startMs).map((position) => (
                  <label key={String(position)}>
                    <input
                      type="radio"
                      name="by"
                      value={position ?? 'day'}
                      checked={tidy.weekdayPosition === position}
                      onChange={() => change({ weekdayPosition: position })}
                    />
                    {byLabel(position)}
                  </label>
                ))}
              </div>
            )}
            <span class="lb" id="repeat-end">
              {t('repeatEnd')}
            </span>
            <div class="opts ends" role="radiogroup" aria-labelledby="repeat-end">
              <label>
                <input
                  type="radio"
                  name="end"
                  value="never"
                  checked={endKind === 'never'}
                  onChange={() => change({ end: { kind: 'never' } })}
                />
                {t('repeatEndNever')}
              </label>
              <label>
                <input
                  type="radio"
                  name="end"
                  value="until"
                  checked={endKind === 'until'}
                  onChange={() => change({ end: { kind: 'until', untilMs: until } })}
                />
                {t('repeatEndUntil')}
                <input
                  type="date"
                  data-f="until"
                  aria-label={t('panelRepeatUntil')}
                  min={isoDate(startMs)}
                  value={isoDate(tidy.end.kind === 'until' ? tidy.end.untilMs : until)}
                  disabled={endKind !== 'until'}
                  onInput={(event) => {
                    const text = (event.target as HTMLInputElement).value
                    if (!text) return
                    const untilMs = parseIsoDate(text)
                    setUntil(untilMs)
                    change({ end: { kind: 'until', untilMs } })
                  }}
                />
              </label>
              <label>
                <input
                  type="radio"
                  name="end"
                  value="count"
                  checked={endKind === 'count'}
                  onChange={() => change({ end: { kind: 'count', count } })}
                />
                {t('repeatEndCount')}
                <input
                  type="number"
                  data-f="count"
                  aria-label={t('repeatEndCountLabel')}
                  min={1}
                  max={MAX_COUNT}
                  value={tidy.end.kind === 'count' ? tidy.end.count : count}
                  disabled={endKind !== 'count'}
                  onInput={(event) => {
                    setCount(numberOf(event))
                    change({ end: { kind: 'count', count: numberOf(event) } })
                  }}
                />
                {t('repeatEndCountUnit')}
              </label>
            </div>
          </>
        )}
        <p class="sum" data-note="repeat-summary" aria-live="polite">
          {describeRule(tidy, startMs, t)}
        </p>
        <div class="acts">
          <button type="button" class="btn" data-act="repeat-cancel" onClick={onClose}>
            {t('buttonCancel')}
          </button>
          <button
            type="button"
            class="btn pri"
            data-act="repeat-apply"
            onClick={() => onApply(tidy)}
          >
            {t('repeatApply')}
          </button>
        </div>
      </div>
    </div>
  )
}
