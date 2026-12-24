// Das kleine Fenster bei der Mail (V135): das seitliche Feld, vorausgefüllt aus der Mail. Die
// Mail bleibt daneben lesbar. Nach dem Speichern steht hier die Meldung; mit ihr schliesst es.
import { useCallback, useEffect, useState } from 'preact/hooks'
import { visibleItems } from '../../core/calendar/choice'
import type { Item, ItemType } from '../../core/calendar/types'
import type { MailSource } from '../../core/mail/excerpt'
import { mailDraft } from '../../core/mail/mail-draft'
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
}

export function MailWindow({ window: mailWindow, source, type, ...shell }: Props) {
  useStoreVersion(shell.store)
  return (
    <AppShell {...shell} mailWindow={mailWindow}>
      <main class="area mailwin">
        {source instanceof Error ? (
          <div class="body failed">
            <p class="emp">{t('mailUnreadable', source.message)}</p>
            <button type="button" class="btn" data-act="close" onClick={mailWindow.close}>
              {t('buttonClose')}
            </button>
          </div>
        ) : (
          <MailPanel source={source} type={type} onDone={mailWindow.close} />
        )}
      </main>
    </AppShell>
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
