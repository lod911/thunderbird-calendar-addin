// «Heute anzeigen» in der Kopfzeile von Planen und Zeit finden.
import { t } from './app-context'
import { Icon } from './icons'

export function TodayButton({ onClick }: { onClick(): void }) {
  return (
    <button
      type="button"
      class="btn nav-today"
      data-shrink="5"
      aria-label={t('navToday')}
      title={t('navTodayHint')}
      onClick={onClick}
    >
      <Icon name="today" />
      <span class="lbl">{t('navToday')}</span>
    </button>
  )
}
