// Das kleine Fenster bei der Mail (V135): das seitliche Feld, vorausgefüllt aus der Mail. Die
// Mail bleibt daneben lesbar. Nach dem Speichern steht hier die Meldung; mit ihr schliesst es.
import { useCallback, useEffect, useRef, useState } from 'preact/hooks'
import { visibleItems, writableCalendars } from '../../core/calendar/choice'
import type { Item, ItemType } from '../../core/calendar/types'
import type { CommandRun, CommandTarget } from '../../core/commands/commands'
import type { MailSource } from '../../core/mail/excerpt'
import { mailDraft } from '../../core/mail/mail-draft'
import type { NoticeRequest } from '../../core/mail/request'
import { draftAsItem, draftItem } from '../../core/panel/draft'
import {
  type QuickAction,
  quickDraft,
  quickExcerpt,
  quickMessage,
  type RecentQuick,
} from '../../core/quick/quick'
import { useActions } from '../actions'
import { type MailWindowServices, t, useApp, useStoreVersion } from '../app-context'
import { AppShell, type ShellProps } from '../CalendarApp'
import { CommandMenu } from '../commands/CommandMenu'
import { runSibling } from '../commands/sibling-command'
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

interface NoticeProps extends ShellProps {
  window: MailWindowServices
  notice: NoticeRequest
}

/** Eine Meldung des Hintergrunds im niedrigen Fenster; sie bleibt, bis der User sie schliesst */
export function NoticeWindow({ window: mailWindow, notice, ...shell }: NoticeProps) {
  const text = t('assignSentNotSaved')
  return (
    <AppShell {...shell} mailWindow={mailWindow}>
      <main class="area mailwin">
        <Failed
          text={notice.reason ? `${text} (${notice.reason})` : text}
          onClose={mailWindow.close}
        />
      </main>
    </AppShell>
  )
}

interface CommandProps extends ShellProps {
  window: MailWindowServices
  /** Die Mail, auf die das Befehlsmenü wirkt; `null`: keine oder mehrere gewählt (V167) */
  source: MailSource | Error | null
  /** «Zuletzt verwendet» (V165) */
  recents: RecentQuick[]
  /** So viele Mails sind markiert */
  mailCount: number
}

/** Das Befehlsmenü im kleinen Fenster bei der Mail (V166) */
export function CommandWindow({
  window: mailWindow,
  source,
  recents,
  mailCount,
  ...shell
}: CommandProps) {
  useStoreVersion(shell.store)
  return (
    <AppShell {...shell} mailWindow={mailWindow}>
      <main class="area mailwin">
        {source instanceof Error ? (
          <Failed text={t('mailUnreadable', source.message)} onClose={mailWindow.close} />
        ) : (
          <CommandsRun
            source={source}
            recents={recents}
            mailCount={mailCount}
            window={mailWindow}
          />
        )}
      </main>
    </AppShell>
  )
}

interface RunProps {
  source: MailSource | null
  recents: RecentQuick[]
  mailCount: number
  window: MailWindowServices
}

/**
 * Erst das Befehlsmenü; der gewählte Befehl läuft dann wie über seinen Knopf (V168): die
 * Schnellaktion mit ihrer Meldung, «aus dieser Mail …» mit dem Feld, alles Allgemeine im
 * Kalender-Tab.
 */
function CommandsRun({ source, recents, mailCount, window: mailWindow }: RunProps) {
  const [chosen, setChosen] = useState<CommandRun | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const { openTab, siblings } = useApp()
  const isWaiting = useRef(false)
  function run(command: CommandRun): void {
    if (command.kind === 'openTab') {
      openTab?.(command.tab)
      mailWindow.close()
    } else if (command.kind === 'sibling' || command.kind === 'quickAction') {
      // Das andere Linus-Add-in führt aus. Bis zu seiner Antwort steht das Befehlsmenü noch da; ein
      // zweites Enter träfe sonst die Mails, die Thunderbird nach dem Verschieben markiert
      if (isWaiting.current) return
      isWaiting.current = true
      void runSibling(siblings, command).then((reason) =>
        reason ? setFailure(reason) : mailWindow.close(),
      )
    } else if (command.kind === 'quick') {
      mailWindow.shrink()
      setChosen(command)
    } else if (command.kind === 'fromMail') {
      mailWindow.grow()
      setChosen(command)
    } else if (
      command.kind === 'new' ||
      command.kind === 'area' ||
      command.kind === 'settings' ||
      command.kind === 'sync'
    ) {
      mailWindow.command(command)
      mailWindow.close()
    } else if (command.kind === 'mailAction') {
      // Thunderbirds eigener Befehl an der Mail; das Fenster schliesst, sobald er läuft
      void mailWindow.mailAction(command.action).then(
        (isDone) => (isDone ? mailWindow.close() : setFailure(t('commandMailFailed'))),
        (error: unknown) => setFailure(error instanceof Error ? error.message : String(error)),
      )
    }
  }
  if (failure) return <Failed text={failure} onClose={mailWindow.close} />
  if (source && chosen?.kind === 'quick') {
    return <QuickRun source={source} action={chosen.action} onDone={mailWindow.close} />
  }
  if (source && chosen?.kind === 'fromMail') {
    return <MailPanel source={source} type={chosen.type} onDone={mailWindow.close} />
  }
  const target: CommandTarget = source
    ? { kind: 'mail', subject: source.subject, recents }
    : { kind: 'none', mailCount }
  return <CommandMenu target={target} onRun={run} onClose={mailWindow.close} />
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
