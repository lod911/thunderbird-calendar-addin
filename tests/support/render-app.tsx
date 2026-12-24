// Stellt den Kalender-Tab mit einer Attrappe von calendarData in den Browser der Tests.
import { render } from 'preact'
import type { AboutServices } from '../../src/calendar/app-context'
import { CalendarApp } from '../../src/calendar/CalendarApp'
import type { Calendar, Item } from '../../src/core/calendar/types'
import type { ChangelogEntry } from '../../src/core/changelog/changelog'
import { DEFAULT_SETTINGS, type Settings } from '../../src/core/settings/settings'
import { CalendarStore } from '../../src/core/store/calendar-store'
import { installFakeMessenger } from './fake-messenger'
import { type FakeSource, fakeSource } from './fake-source'
import { calendar } from './items'

/** «Heute» in den Tests der Oberfläche: Dienstag, 12. Januar 2027, 09:40 */
export const NOW = new Date(2027, 0, 12, 9, 40).getTime()
export const at = (day: number, hour = 0, minute = 0) =>
  new Date(2027, 0, day, hour, minute).getTime()

export interface RenderedApp {
  root: HTMLElement
  source: FakeSource
  store: CalendarStore
  about: FakeAbout
  settings(): Settings
  /** Wartet, bis Lesen, Speichern und Neuzeichnen durch sind */
  settled(): Promise<void>
  $<T extends HTMLElement = HTMLElement>(selector: string): T | null
  $$<T extends HTMLElement = HTMLElement>(selector: string): T[]
  text(selector: string): string
  click(selector: string): Promise<void>
  unmount(): void
}

export interface AppOptions {
  items?: Item[]
  calendars?: Calendar[]
  settings?: Partial<Settings>
  width?: number
  height?: number
  /** Die installierte Version */
  version?: string
  /** Was die Seite «Releases» liefert; ein Fehler steht für «kein Netz» */
  published?: ChangelogEntry[] | Error
}

/** Attrappe der Dienste für «Change-Log», «3rd-Party Libraries» und «Über» */
export interface FakeAbout extends AboutServices {
  /** Die Adressen, die im Browser aufgegangen wären */
  opened: string[]
  /** Wie oft nach der neuesten Version gefragt wurde */
  asked: number
}

export async function renderApp({
  items = [],
  calendars = [calendar()],
  settings = {},
  width = 1280,
  height = 800,
  version = '0.2.0',
  published = [],
}: AppOptions = {}): Promise<RenderedApp> {
  const about: FakeAbout = {
    version,
    opened: [],
    asked: 0,
    openLink: (url) => void about.opened.push(url),
    loadPublishedChangelog: async () => {
      about.asked += 1
      if (published instanceof Error) throw published
      return published
    },
  }
  installFakeMessenger()
  const root = document.createElement('div')
  root.id = 'app'
  root.style.cssText = `position:fixed;left:0;top:0;width:${width}px;height:${height}px`
  document.body.append(root)
  const source = fakeSource(items, calendars)
  const store = new CalendarStore(source, { reloadDelayMs: 0, now: () => NOW })
  let current: Settings = { ...DEFAULT_SETTINGS, ...settings }
  const now = () => NOW
  const draw = () =>
    render(
      <CalendarApp
        store={store}
        settings={current}
        now={now}
        about={about}
        onSettingsChange={(next) => {
          current = next
          draw()
        }}
      />,
      root,
    )
  const settled = async () => {
    // Preact führt Effekte erst nach dem Zeichnen aus, spätestens nach 35 ms
    await new Promise<void>((resolve) => setTimeout(resolve, 45))
    // Ruhig ist es, wenn sich der Speicher über drei Atemzüge nicht mehr ändert
    let [seen, quiet] = [store.version, 0]
    for (let round = 0; round < 60 && quiet < 3; round += 1) {
      await new Promise<void>((resolve) => setTimeout(resolve, 10))
      quiet = store.version === seen ? quiet + 1 : 0
      seen = store.version
    }
  }
  await store.start()
  draw()
  await settled()
  const app: RenderedApp = {
    root,
    source,
    store,
    about,
    settings: () => current,
    settled,
    $: (selector) => root.ownerDocument.querySelector(`#app ${selector}`),
    $$: (selector) => [...root.ownerDocument.querySelectorAll<never>(`#app ${selector}`)],
    text: (selector) => app.$(selector)?.textContent?.trim() ?? '',
    click: async (selector) => {
      const target = app.$(selector)
      if (!target) throw new Error(`Nicht gefunden: ${selector}`)
      target.click()
      await settled()
    },
    unmount: () => {
      render(null, root)
      store.stop()
      root.remove()
    },
  }
  return app
}
