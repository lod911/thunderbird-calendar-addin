// Vorschläge aus «Zeit finden» buchen: die Zeiten im Formular und der Knopf unter der Liste.
import { type Slot, slotLabel } from '../../core/find-time/slots'
import { formatTime } from '../../core/format/format'
import { t } from '../app-context'
import { Icon } from '../icons'

/** Im Formular an der Stelle von Datum und Zeit */
export function BookTimes({ slots }: { slots: Slot[] }) {
  return (
    <div class="fld">
      <span class="lb">{t('bookTimes')}</span>
      <ul class="lktimes">
        {slots.map((slot) => (
          <li key={slot.startMs}>
            {slotLabel(slot)}
            {slot.shape === 'start' && (
              <span class="muted"> · {t('bookUntil', formatTime(slot.endMs))}</span>
            )}
            {slot.shape === 'date' && <span class="muted"> · {t('allDay')}</span>}
          </li>
        ))}
      </ul>
      <span class="muted small">{t('bookTimesHint')}</span>
    </div>
  )
}

interface Props {
  /** Vorschläge, die noch nicht gebucht sind */
  open: Slot[]
  bookedCount: number
  onBook(): void
  /** `null`: Die gebuchten Termine sind noch nicht gelesen */
  onShow: (() => void) | null
}

export function BookButton({ open, bookedCount, onBook, onShow }: Props) {
  return (
    <>
      {bookedCount > 0 && (
        <span class="chip ok booked" role="status">
          <Icon name="check" />
          {bookedCount === 1 ? t('bookedOne') : t('bookedMany', bookedCount)}
          <button type="button" disabled={!onShow} onClick={() => onShow?.()}>
            {t('bookedShow')}
          </button>
        </span>
      )}
      {open.length > 0 && (
        <button type="button" class="btn" data-act="book" onClick={onBook}>
          <Icon name="cal" />
          {open.length === 1 ? t('bookAsOne') : t('bookAsMany', open.length)}
        </button>
      )}
    </>
  )
}
