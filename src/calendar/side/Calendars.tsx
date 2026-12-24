// Die Kalender in der Seitenleiste: ein- und ausblenden, Kalender für neue Einträge wählen.
import { defaultCalendarId, listedCalendars, writableCalendars } from '../../core/calendar/choice'
import { DEFAULT_COLOR, t, useApp } from '../app-context'
import { Icon } from '../icons'

export function Calendars() {
  const { store, settings, updateSettings } = useApp()
  const calendars = listedCalendars(store.calendars)
  const writable = writableCalendars(store.calendars)
  const standardId = defaultCalendarId(store.calendars, settings.defaultCalendarId)
  const hidden = settings.hiddenCalendarIds
  const failed = store.failedCalendars()

  const toggle = (calendarId: string, isShown: boolean) =>
    updateSettings({
      hiddenCalendarIds: isShown
        ? hidden.filter((id) => id !== calendarId)
        : [...hidden.filter((id) => id !== calendarId), calendarId],
    })

  return (
    <section data-section="calendars">
      <div class="shead">
        <h3>{t('calendarsTitle')}</h3>
      </div>
      {calendars.map((calendar) => (
        <label
          key={calendar.id}
          class="calrow"
          style={{ '--c': calendar.color || DEFAULT_COLOR }}
          data-calendar={calendar.id}
        >
          <input
            type="checkbox"
            checked={!hidden.includes(calendar.id)}
            onChange={(event) => toggle(calendar.id, event.currentTarget.checked)}
          />
          <span class="dot" />
          <span class="nm">{calendar.name}</span>
          {failed.includes(calendar.id) ? (
            <span class="mark bad" title={t('calendarUnreadable')}>
              <Icon name="warn" />
            </span>
          ) : (
            calendar.isReadOnly && (
              <span class="mark" title={t('itemReadOnly')}>
                <Icon name="lock" />
              </span>
            )
          )}
          {calendar.id === standardId && <span class="tag">{t('calendarDefaultTag')}</span>}
        </label>
      ))}
      {writable.length > 0 && (
        <div class="deflt">
          <label for="default-calendar">{t('calendarDefaultLabel')}</label>
          <select
            id="default-calendar"
            value={standardId ?? ''}
            onChange={(event) => updateSettings({ defaultCalendarId: event.currentTarget.value })}
          >
            {writable.map((calendar) => (
              <option key={calendar.id} value={calendar.id}>
                {calendar.name}
              </option>
            ))}
          </select>
        </div>
      )}
    </section>
  )
}
