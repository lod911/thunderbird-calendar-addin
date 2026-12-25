// Das kleine Fenster bei der Mail (V135): das seitliche Feld, vorausgefüllt aus der Mail. Die
// Mail bleibt daneben lesbar. Nach dem Speichern steht hier die Meldung; mit ihr schliesst es.
import { useCallback, useEffect, useRef, useState } from 'preact/hooks'
import { visibleItems, writableCalendars } from '../../core/calendar/choice'
import type { Item, ItemType } from '../../core/calendar/types'
import type { MailSource } from '../../core/mail/excerpt'
import { mailDraft } from '../../core/mail/mail-draft'
import { draftAsItem, draftItem } from '../../core/panel/draft'
import { type QuickAction, quickDraft, quickExcerpt, quickMessage } from '../../core/quick/quick'
import { useActions } from '../actions'
import { type MailWindowServices, t, useApp, useStoreVersion } from '../app-context'
import { AppShell, type ShellProps } from '../CalendarApp'
import { ItemPanel } from '../panel/ItemPanel'
import { useDraftContext, usePanel } from '../panel/panel-context'
import '../calendar.css'

interface Props extends ShellProps {
  window: MailWindowServices
  /** Die Mail; ein Fehler: Sie liess sich nicht lesen */
  source: MailSource | Error
  /** Der gedrückte Knopf: «Aufgabe» oder «Termin» */
  type: ItemType
  /** Eine Schnellaktion: Der Eintrag entsteht sofort, hier steht nur die Meldung (V164) */
  quick?: QuickAction | null
}

export function MailWindow({ window: mailWindow, source, type, quick = null, ...shell }: Props) {
  useStoreVersion(shell.store)
  return (
    <AppShell {...shell} mailWindow={mailWindow}>
      <main class="area mailwin">
        {source instanceof Error ? (
          <Failed text={t('mailUnreadable', source.message)} onClose={mailWindow.close} />
        ) : quick ? (
          <QuickRun source={source} action={quick} onDone={mailWindow.close} />
        ) : (
          <MailPanel source={source} type={type} onDone={mailWindow.close} />
        )}
      </main>
    </AppShell>
  )
}

function Failed({ text, onClose }: { text: string; onClose(): void }) {
  return (
    <div class="body failed">
      <p class="emp">{text}</p>
      <button type="button" class="btn" data-act="close" onClick={onClose}>
        {t('buttonClose')}
      </button>
    </div>
  )
}

interface QuickProps {
  source: MailSource
  action: QuickAction
  onDone(): void
}

/**
 * Legt den Eintrag der Schnellaktion sofort an, ohne Feld und ohne Frage (V163). Die Meldung trägt
 * «Rückgängig» und «Bearbeiten»; «Bearbeiten» zeigt hier das Feld zu diesem Eintrag.
 */
function QuickRun({ source, action, onDone }: QuickProps) {
  const { settings, store, mailWindow } = useApp()
  const panel = usePanel()
  const actions = useActions()
  const context = useDraftContext()
  const [phase, setPhase] = useState<'working' | 'done' | 'noCalendar'>('working')
  const hasStarted = useRef(false)
  const hidden = settings.hiddenCalendarIds
  const filter = useCallback((list: Item[]) => visibleItems(list, hidden), [hidden])

  useEffect(() => {
    if (hasStarted.current) return
    hasStarted.current = true
    const entered = quickDraft(source, action, context, t)
    const calendar = writableCalendars(store.calendars, action.type).find(
      ({ id }) => id === entered.calendarId,
    )
    if (!calendar) return setPhase('noCalendar')
    const { draft, isWithoutText } = quickExcerpt(entered, calendar, settings.excerptLevels)
    const entry = draftItem(draft)
    void actions
      .create(
        entry,
        { ...draftAsItem(draft), attendees: entry.attendees ?? [] },
        (saved) => quickMessage(saved, isWithoutText, t),
        (saved) => ({
          label: t('quickEdit'),
          run: () => {
            mailWindow?.grow()
            panel.openItem(saved)
          },
        }),
      )
      .then(() => setPhase('done'))
  }, [])

  // Zu, sobald die Meldung verschwindet oder erledigt ist und kein Feld offen steht
  const isOver = phase === 'done' && panel.state === null && !actions.isToastShown
  useEffect(() => {
    if (isOver) onDone()
  }, [isOver, onDone])

  if (phase === 'noCalendar') return <Failed text={t('quickNoCalendar')} onClose={onDone} />
  return (
    <div class="body">
      {phase === 'working' && <p class="emp">{t('quickWorking')}</p>}
      <ItemPanel filter={filter} />
    </div>
  )
}

interface PanelProps {
  source: MailSource
  type: ItemType
  onDone(): void
}

function MailPanel({ source, type, onDone }: PanelProps) {
  const { settings } = useApp()
  const panel = usePanel()
  const actions = useActions()
  const context = useDraftContext()
  const [wasOpened, setOpened] = useState(false)
  const hidden = settings.hiddenCalendarIds
  const filter = useCallback((list: Item[]) => visibleItems(list, hidden), [hidden])

  useEffect(() => {
    panel.openMail(mailDraft(source, type, context, t))
    setOpened(true)
  }, [source, type])

  // Abgebrochen: gleich zu. Gespeichert: zu, sobald die Meldung verschwindet oder erledigt ist.
  const isOver = wasOpened && panel.state === null && !actions.isToastShown
  useEffect(() => {
    if (isOver) onDone()
  }, [isOver, onDone])

  return (
    <div class="body">
      <ItemPanel filter={filter} />
    </div>
  )
}
