import { render } from 'preact'
import { MAIL_WINDOW, QUICK_WINDOW } from '../background/mail-action'
import { inheritedHiddenIds } from '../core/calendar/choice'
import type { Item } from '../core/calendar/types'
import type { LinusTab } from '../core/commands/commands'
import { type MenuRequest, parseCommandsRequest, type TabCommand } from '../core/commands/request'
import type { FindRequest } from '../core/find-time/request'
import { parseMailRequest, parseNoticeRequest, type ShowRequest } from '../core/mail/request'
import { isReminderRequest } from '../core/reminder/reminder'
import { type ReminderFailure, readSettled } from '../core/reminder/work'
import { DEFAULT_SETTINGS, type Settings } from '../core/settings/settings'
import { CalendarStore } from '../core/store/calendar-store'
import { startView, type TaskView } from '../core/tasks/task-view'
import { itemKey } from '../core/view-cache/view-cache'
import { lockForOtherMails } from '../linus-common/quick-action-commands'
import * as calendarData from '../platform/calendar-data'
import { getMessage } from '../platform/i18n'
import {
  assignByMail,
  closeWindow,
  composeTable,
  currentWindowId,
  forwardMail,
  insertTableInEditor,
  onFindRequest,
  onShowRequest,
  onShowTask,
  onTabCommand,
  onTasksMenu,
  openCalendarTab,
  openMail,
  openTasksTab,
  readMail,
  replyToMail,
  replyWithTable,
  requestTabCommand,
  resizeWindow,
  showInCalendar,
  showMailInFolder,
} from '../platform/mail'
import { runMailAction } from '../platform/mail-action'
import { hideAddressBar, loadTakeover, onTakeoverChange, openSetup } from '../platform/old-calendar'
import { otherTab } from '../platform/other-tab'
import { localPlaces, onlinePlaces } from '../platform/places'
import { loadPublishedChangelog } from '../platform/published-changelog'
import {
  onReminderFailures,
  reminderWorkSent,
  sendReminderWork,
  takeReminderFailures,
} from '../platform/reminder-work'
import { closeTab, getAddonVersion, openLink } from '../platform/runtime'
import {
  loadSiblingCommands,
  runSiblingCommand,
  siblingQuickActionCommands,
} from '../platform/sibling-commands'
import {
  changeSiblingSetting,
  loadSiblingAbout,
  loadSiblingSettings,
  siblingQuickActions,
} from '../platform/sibling-settings'
import {
  loadRecentCommands,
  loadRecents,
  loadSettings,
  loadStartSnapshot,
  loadTaskView,
  onSettingsChange,
  rememberCommand,
  rememberRecent,
  saveSettings,
  saveStartSnapshot,
  saveTaskView,
} from '../platform/storage'
import type {
  AboutServices,
  MailServices,
  MailWindowServices,
  PlaceServices,
  ReminderServices,
  SiblingServices,
} from './app-context'
import { CalendarApp } from './CalendarApp'
import { CommandWindow, MailWindow, NoticeWindow } from './mail/MailWindow'
import { ReminderWindow } from './reminder/ReminderWindow'
import { SettingsPage } from './settings/SettingsPage'
import { TasksApp } from './tasks/TasksApp'

/** So lange wartet der Tab der Aufgaben, bevor er die geänderte Ansicht merkt: nicht je Tastendruck */
const VIEW_SAVE_MS = 300
/** So breit wird das Fenster bei der Mail, solange das Overlay «Wann?» offen ist */
const WIDE_WINDOW = 1120
/** So lange gelten die gelesenen Orte für das Feld «Ort» (K10.4) */
const PLACES_FRESH_MS = 5 * 60 * 1000

const failed = (what: string) => (error: unknown) => {
  console.error(`[Linus-Kalender] ${what}`, error)
}

/** Das Gespräch mit der anderen Lasche; es endet, wenn diese Seite verschwindet */
function talkAs(tab: LinusTab) {
  const talk = otherTab(tab, failed('Lasche nicht nach vorn geholt'))
  addEventListener('pagehide', talk.leave)
  return talk
}

/** Für die Tempo-Messung: Ab hier steht der Inhalt des Tabs oder des kleinen Fensters */
const markShown = () => performance.mark('linus-kalender-sichtbar')

const root = document.getElementById('app')
if (root) {
  // Gleich zu Beginn, damit der Tab beim Aufbau nicht springt; die kleinen Fenster haben keine
  void hideAddressBar().catch(failed('Adresszeile nicht ausgeblendet'))
  const mailRequest = parseMailRequest(location.search)
  const commandsRequest = parseCommandsRequest(location.search)
  const store = new CalendarStore(calendarData, { save: saveStartSnapshot })
  // Einstellungen und der Stand vom letzten Mal kommen aus `storage.local`, ohne auf Thunderbirds
  // Kalender zu warten; so steht der Tab sofort. Ohne lesbare Einstellungen gilt der Standard.
  const [stored, snapshot, takenOver] = await Promise.all([
    loadSettings().catch(() => DEFAULT_SETTINGS),
    loadStartSnapshot().catch(() => null),
    loadTakeover().catch(() => null),
  ])
  // Ob Linus-Kalender Thunderbirds Kalender ersetzt, entscheidet und meldet der Hintergrund
  let takeover = takenOver
  store.restore(snapshot)
  let settings = stored
  const change = (next: Settings) => {
    settings = next
    draw()
    saveSettings(next).catch(failed('Einstellungen nicht gespeichert'))
  }
  const about: AboutServices = {
    version: getAddonVersion(),
    openLink: (url) => void openLink(url).catch(failed('Link nicht geöffnet')),
    loadPublishedChangelog,
  }
  const mail: MailServices = {
    open: openMail,
    show: showMailInFolder,
    reply: replyToMail,
    forward: forwardMail,
    composeTable,
    replyWithTable,
    insertTable: insertTableInEditor,
    assign: assignByMail,
  }
  const siblings: SiblingServices = {
    settings: loadSiblingSettings,
    setSetting: changeSiblingSetting,
    about: loadSiblingAbout,
    quickActions: siblingQuickActions,
    commands: loadSiblingCommands,
    runCommand: runSiblingCommand,
    // Das kleine Fenster kennt aus seiner Adresse das Hauptfenster dahinter und was dort beim
    // Öffnen markiert war; ein Tab liegt darin
    quickActionMenu: async () => {
      if (!commandsRequest) {
        const windowId = await currentWindowId()
        return windowId === null ? null : siblingQuickActionCommands.load(windowId)
      }
      const { windowId, selection } = commandsRequest
      if (windowId === null) return null
      return lockForOtherMails(await siblingQuickActionCommands.load(windowId), selection)
    },
    runQuickAction: siblingQuickActionCommands.run,
    recentCommands: loadRecentCommands,
    rememberCommand: (key) => void rememberCommand(key).catch(() => {}),
  }
  // Die Orte ohne Netz gelten ein paar Minuten; so liest nicht jedes Öffnen des Felds alles neu
  let knownPlaces: { atMs: number; list: ReturnType<typeof localPlaces> } | null = null
  const places: PlaceServices = {
    local: () => {
      const nowMs = Date.now()
      if (!knownPlaces || nowMs - knownPlaces.atMs > PLACES_FRESH_MS) {
        knownPlaces = { atMs: nowMs, list: localPlaces(calendarData.getItems, nowMs) }
      }
      return knownPlaces.list
    },
    online: onlinePlaces,
  }
  /** Das Öffnen des anderen Tabs, solange es läuft: Das Fenster bei der Mail wartet darauf */
  let opening: Promise<void> | null = null
  const openTab = (tab: LinusTab) => {
    opening = (tab === 'tasks' ? openTasksTab() : openCalendarTab()).catch(
      failed('Tab nicht geöffnet'),
    )
  }
  const shared = () => ({
    store,
    settings,
    onSettingsChange: change,
    about,
    mail,
    siblings,
    places,
    takeover,
    openTab,
  })

  let draw: () => void = () => {}
  onTakeoverChange((state) => {
    takeover = state
    draw()
  })
  const notice = parseNoticeRequest(location.search)
  if (notice) {
    // Der Hintergrund meldet etwas, das der User wissen muss (V173); mehr zeigt das Fenster nicht
    document.title = getMessage('extensionName')
    const close = () => void closeWindow()
    const noticeWindow: MailWindowServices = {
      showInCalendar: close,
      shrink: () => {},
      command: close,
      setWide: () => {},
      grow: () => {},
      remember: () => {},
      mailAction: () => Promise.resolve(false),
      close,
    }
    draw = () => render(<NoticeWindow {...shared()} window={noticeWindow} notice={notice} />, root)
    draw()
    markShown()
  } else if (mailRequest || commandsRequest) {
    // Das kleine Fenster bei der Mail: erst lesen, dann das Feld vorausgefüllt zeigen
    let showing: Promise<void> | null = null
    const mailWindow: MailWindowServices = {
      showInCalendar: (item) => {
        showing = showInCalendar(item).catch(failed('Kalender-Tab nicht geöffnet'))
      },
      shrink: () =>
        void resizeWindow(QUICK_WINDOW.width, QUICK_WINDOW.height).catch(
          failed('Fenstergrösse nicht geändert'),
        ),
      command: (run) => {
        showing = requestTabCommand({ run, at: Date.now() }).catch(
          failed('Kalender-Tab nicht geöffnet'),
        )
      },
      setWide: (isWide) =>
        void resizeWindow(isWide ? WIDE_WINDOW : MAIL_WINDOW.width).catch(
          failed('Fenstergrösse nicht geändert'),
        ),
      grow: () =>
        void resizeWindow(MAIL_WINDOW.width, MAIL_WINDOW.height).catch(
          failed('Fenstergrösse nicht geändert'),
        ),
      remember: (entry) =>
        void rememberRecent(entry).catch(failed('«Zuletzt verwendet» nicht gespeichert')),
      mailAction: (action) =>
        messageId === null ? Promise.resolve(false) : runMailAction(messageId, action),
      // «Im Kalender zeigen» und «Linus-Aufgaben öffnen» müssen fertig sein, bevor das Fenster
      // verschwindet
      close: () => void Promise.all([showing, opening]).finally(() => closeWindow()),
    }
    draw = () => {}
    const messageId = mailRequest ? mailRequest.messageId : (commandsRequest?.messageId ?? null)
    const [source, recents] = await Promise.all([
      messageId === null
        ? null
        : readMail(messageId).catch((error: unknown) =>
            error instanceof Error ? error : new Error(String(error)),
          ),
      commandsRequest ? loadRecents().catch(() => []) : [],
      store.start().catch(failed('Kalender nicht lesbar')),
    ])
    if (mailRequest && source) {
      draw = () =>
        render(
          <MailWindow
            {...shared()}
            window={mailWindow}
            source={source}
            type={mailRequest.type}
            quick={mailRequest.quick ?? null}
          />,
          root,
        )
    } else {
      document.title = getMessage('commandsTitle')
      draw = () =>
        render(
          <CommandWindow
            {...shared()}
            window={mailWindow}
            source={source}
            recents={recents}
            mailCount={commandsRequest?.mailCount ?? 0}
          />,
          root,
        )
    }
    draw()
    markShown()
  } else if (isReminderRequest(location.search)) {
    // Das Fenster der Erinnerungen: Die Liste führt Thunderbird, hier wird sie nur gezeigt
    document.title = getMessage('reminderWindowTitle')
    let list: Item[] = []
    let failures: ReminderFailure[] = []
    let showing: Promise<void> | null = null
    let isClosing = false
    const reminders: ReminderServices = {
      settle: async (work) => {
        const outcome = await sendReminderWork(work)
        // Nicht einmal übergeben: Dann merkt auch niemand den Fehler; das Fenster bleibt und meldet ihn
        if (!outcome.ok && outcome.isUnsent) {
          isClosing = false
          failures = [{ key: itemKey(work.item), title: work.item.title, error: outcome.error }]
          draw()
        }
        return outcome
      },
      show: (item, area) => {
        showing = showInCalendar(item, area).catch(failed('Kalender-Tab nicht geöffnet'))
      },
      // Erst wenn das Hintergrundskript alle Arbeit hat: Sie läuft dort weiter
      close: () => {
        isClosing = true
        void Promise.all([showing, reminderWorkSent()]).then(
          () => (isClosing ? closeWindow() : undefined),
          (error: unknown) => {
            isClosing = false
            failed('Arbeit nicht übergeben')(error)
          },
        )
      },
    }
    draw = () => {}
    const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
    const refresh = async () => {
      list = await readSettled(calendarData.getReminders, pause, list.length === 0)
      draw()
    }
    // Was im Hintergrund gescheitert ist, meldet das Fenster, das offen ist. Ein Fenster, das
    // gerade schliesst, lässt die Fehler liegen: Das Hintergrundskript zeigt dann ein neues.
    const showFailures = async () => {
      if (isClosing) return
      const taken = await takeReminderFailures()
      if (taken.length === 0) return
      failures = taken
      draw()
    }
    calendarData.onReminder(() => void refresh().catch(failed('Erinnerungen nicht lesbar')))
    onReminderFailures(() => void showFailures().catch(failed('Fehler nicht lesbar')))
    await Promise.all([
      refresh().catch(failed('Erinnerungen nicht lesbar')),
      showFailures().catch(failed('Fehler nicht lesbar')),
      store.start().catch(failed('Kalender nicht lesbar')),
    ])
    draw = () =>
      render(
        <ReminderWindow {...shared()} window={reminders} list={list} failures={failures} />,
        root,
      )
    draw()
    markShown()
  } else if (root.dataset.page === 'settings') {
    // Der Schraubenschlüssel in der Add-on-Verwaltung: ein Tab nur mit dem Dialog «Einstellungen»
    draw = () =>
      render(
        <SettingsPage
          {...shared()}
          onClose={() => void closeTab().catch(failed('Tab nicht geschlossen'))}
        />,
        root,
      )
    draw()
    markShown()
    store.start().catch(failed('Kalender nicht lesbar'))
  } else if (root.dataset.page === 'tasks') {
    // Der Tab «Linus-Aufgaben»: beginnt mit der Ansicht vom letzten Mal und merkt jede Änderung
    document.title = getMessage('tasksName')
    const view = await loadTaskView().catch(() => startView())
    let menuRequest: MenuRequest | null = null
    let shownTask: ShowRequest | null = null
    let saving: ReturnType<typeof setTimeout> | undefined
    const talk = talkAs('tasks')
    const remember = (next: TaskView) => {
      clearTimeout(saving)
      saving = setTimeout(
        () => void saveTaskView(next).catch(failed('Ansicht nicht gespeichert')),
        VIEW_SAVE_MS,
      )
    }
    draw = () =>
      render(
        <TasksApp
          {...shared()}
          setUp={openSetup}
          otherTab={talk}
          view={view}
          onViewChange={remember}
          showInCalendar={(item) =>
            void showInCalendar(item).catch(failed('Kalender-Tab nicht geöffnet'))
          }
          menuRequest={menuRequest}
          shown={shownTask}
        />,
        root,
      )
    draw()
    // Das Kürzel für das Befehlsmenü, ausserhalb der Seite gedrückt
    onTasksMenu((request) => {
      menuRequest = request
      draw()
    })
    // Ein anderes Linus-Add-in will eine Aufgabe sehen (K12.15)
    onShowTask((request) => {
      shownTask = request
      draw()
    })
    markShown()
    store.start().catch(failed('Kalender nicht lesbar'))
  } else {
    let shown: ShowRequest | null = null
    let findRequest: FindRequest | null = null
    let command: TabCommand | null = null
    const talk = talkAs('calendar')
    draw = () =>
      render(
        <CalendarApp
          {...shared()}
          setUp={openSetup}
          otherTab={talk}
          shown={shown}
          findRequest={findRequest}
          command={command}
        />,
        root,
      )
    draw()
    onTabCommand((request) => {
      command = request
      draw()
    })
    // Ab hier steht der Tab, mit dem Stand vom letzten Mal
    markShown()
    onShowRequest((request) => {
      shown = request
      draw()
    })
    onFindRequest((request) => {
      findRequest = request
      draw()
    })
    store
      .start()
      .then(() => {
        // Allererster Start: Was in Thunderbirds eigenem Kalender abgewählt ist, bleibt abgewählt
        if (settings.calendarsInherited) return
        change({
          ...settings,
          hiddenCalendarIds: inheritedHiddenIds(store.calendars, settings.hiddenCalendarIds),
          calendarsInherited: true,
        })
      })
      .catch(failed('Kalender nicht lesbar'))
  }
  // Ein anderes Fenster des Add-ins hat die Einstellungen geändert
  onSettingsChange((next) => {
    if (JSON.stringify(next) === JSON.stringify(settings)) return
    settings = next
    draw()
  })
}
