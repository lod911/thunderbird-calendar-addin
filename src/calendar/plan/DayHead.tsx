// Der Tag am Kopf einer Spalte und in der Zelle des Monats: nur die Zahl oder das ganze Datum
// («Kalendertag mit Monatsname anzeigen»). Lang und kurz stehen beide da; das CSS zeigt, was in
// die Spalte passt.
import {
  formatDayAndMonthShort,
  formatDayFull,
  monthName,
  weekdayLong,
  weekdayShort,
} from '../../core/format/format'

interface Props {
  dayMs: number
  withMonth: boolean
}

/** Ab so vielen Buchstaben braucht der Monat mehr Platz: «September» */
const LONG_MONTH = 7
const longClass = (dayMs: number) => (monthName(dayMs).length >= LONG_MONTH ? ' lm' : '')

function ShortDate({ dayMs }: { dayMs: number }) {
  const [day, month] = formatDayAndMonthShort(dayMs)
  return (
    <>
      {day}
      <span class="mm"> {month}</span>
    </>
  )
}

/** Wochentag, darunter das Datum */
export function DayHead({ dayMs, withMonth }: Props) {
  if (!withMonth) {
    return (
      <>
        <span class="wd">{weekdayShort(dayMs)}</span>
        <b>{new Date(dayMs).getDate()}</b>
      </>
    )
  }
  return (
    <>
      <span class={`ld${longClass(dayMs)}`}>
        <span>{weekdayLong(dayMs)}</span>
        <b>{formatDayFull(dayMs)}</b>
      </span>
      <span class="sd">
        <span>{weekdayShort(dayMs)}</span>
        <b>
          <ShortDate dayMs={dayMs} />
        </b>
      </span>
    </>
  )
}

/** Das Datum in der Zelle des Monats */
export function DayNumber({ dayMs, withMonth }: Props) {
  if (!withMonth) return <>{new Date(dayMs).getDate()}</>
  return (
    <>
      <span class={`ln${longClass(dayMs)}`}>{formatDayFull(dayMs)}</span>
      <span class="sn">
        <ShortDate dayMs={dayMs} />
      </span>
    </>
  )
}
