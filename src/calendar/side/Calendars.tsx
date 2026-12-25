// Die Kalender in der Seitenleiste: ein- und ausblenden, Kalender für neue Einträge wählen.
import { useRef, useState } from 'preact/hooks'
import { defaultCalendarId, listedCalendars, writableCalendars } from '../../core/calendar/choice'
import { type SetupCommand, setupMenu } from '../../core/calendar/setup-menu'
import type { Calendar } from '../../core/calendar/types'
import { useActions } from '../actions'
import { DEFAULT_COLOR, t, useApp } from '../app-context'
import { Icon } from '../icons'
import { PopMenu } from '../menu/PopMenu'

/**
 * «Kalender einrichten …» (V177): Neu anlegen, Eigenschaften und Entfernen bleiben bei Thunderbirds
 * eigenen Fenstern; die Zeile macht sie ohne den alten Kalender-Tab erreichbar.
 */
function SetupRow({
  calendars,
  setUp,
}: {
  calendars: Calendar[]
  setUp(command: SetupCommand): Promise<number | null>
}) {
  const { toast } = useActions()
  const row = useRef<HTMLButtonElement>(null)
  const [place, setPlace] = useState<{ x: number; y: number } | null>(null)
  // Ein Klick auf die Zeile bei offenem Menü schliesst es nur
  const wasOpen = useRef(false)
  const menu = setupMenu(calendars, t)

  return (
    <>
      <button
        ref={row}
        type="button"
        class="setup"
        data-act="setup"
        aria-haspopup="menu"
        aria-expanded={place !== null}
        onPointerDown={() => {
          wasOpen.current = place !== null
        }}
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect()
          setPlace(wasOpen.current ? null : { x: box.left, y: box.bottom + 2 })
          wasOpen.current = false
        }}
      >
        <Icon name="gear" />
        {t('setupRow')}
      </button>
      {place && (
        <PopMenu
          title={menu.title}
          groups={menu.groups}
          {...place}
          onClose={(keepsFocus) => {
            setPlace(null)
            if (keepsFocus) row.current?.focus()
          }}
          onRun={(command) => {
            const isRefresh = command.id === 'refresh'
            void setUp(command).then(
              (refreshed) => {
                if (isRefresh) toast(t(refreshed ? 'setupRefreshing' : 'setupNothingToRefresh'))
              },
              (error: unknown) =>
                toast(
                  t(
                    isRefresh ? 'setupRefreshFailed' : 'setupFailed',
                    error instanceof Error ? error.message : String(error),
                  ),
                  { isError: true },
                ),
            )
          }}
          attrs={(command): Record<string, string> =>
            'calendarId' in command ? { 'data-calendar': command.calendarId } : {}
          }
        />
      )}
    </>
  )
}

export function Calendars() {
  const { store, settings, updateSettings, setUp } = useApp()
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
      {setUp && <SetupRow calendars={store.calendars} setUp={setUp} />}
    </section>
  )
}
