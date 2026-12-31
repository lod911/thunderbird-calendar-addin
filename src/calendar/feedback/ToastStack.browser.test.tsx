// Mehrere Meldungen übereinander: Reihenfolge, eigene Zeit, eigene Knöpfe, bleibende Meldungen.
import { type ComponentChildren, render } from 'preact'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { contrast } from '../../../tests/support/contrast'
import { installFakeMessenger } from '../../../tests/support/fake-messenger'
import { fakeSource } from '../../../tests/support/fake-source'
import '../calendar.css'
import { DEFAULT_SETTINGS } from '../../core/settings/settings'
import { CalendarStore } from '../../core/store/calendar-store'
import { type Actions, ActionsProvider, useActions } from '../actions'
import { AppContext, type AppServices } from '../app-context'
import { ToastStack } from './Toast'

let root: HTMLElement
let actions: Actions
/** Die gestellten Fristen, in der Reihenfolge der Meldungen; `run` lässt eine ablaufen */
let timers: { run(): void; delay: number }[]
const SECONDS = 7

beforeEach(() => {
  installFakeMessenger()
  root = document.createElement('div')
  root.id = 'app'
  document.body.append(root)
  timers = []
  const original = window.setTimeout.bind(window)
  vi.spyOn(window, 'setTimeout').mockImplementation(((run: () => void, delay = 0) => {
    if (delay !== SECONDS * 1000) return original(run, delay)
    timers.push({ run, delay })
    return 0
  }) as typeof window.setTimeout)
})
afterEach(() => {
  render(null, root)
  root.remove()
  vi.restoreAllMocks()
})

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 60))
const $$ = (selector: string) => [...root.querySelectorAll<HTMLElement>(selector)]
const messages = () => $$('.toast .msg').map((message) => message.textContent)
/** Die Meldung mit diesem Text */
function toastOf(message: string): HTMLElement {
  const found = $$('.toast').find((entry) => entry.querySelector('.msg')?.textContent === message)
  if (!found) throw new Error(`Keine Meldung: ${message}`)
  return found
}
async function press(message: string, selector: string): Promise<void> {
  const button = toastOf(message).querySelector<HTMLElement>(selector)
  if (!button) throw new Error(`Kein Knopf ${selector}`)
  button.click()
  await settled()
}

function Grab() {
  actions = useActions()
  return null
}
async function open(children?: ComponentChildren): Promise<void> {
  const services = {
    settings: { ...DEFAULT_SETTINGS, toastSeconds: SECONDS },
    store: new CalendarStore(fakeSource([])),
  } as AppServices
  render(
    <AppContext.Provider value={services}>
      <ActionsProvider>
        <Grab />
        {children}
      </ActionsProvider>
    </AppContext.Provider>,
    root,
  )
  await settled()
}

async function inViewport(width: number, height: number, run: () => Promise<void>) {
  const before = { width: window.innerWidth, height: window.innerHeight }
  await page.viewport(width, height)
  try {
    await run()
  } finally {
    await page.viewport(before.width, before.height)
  }
}

describe('Meldungen übereinander', () => {
  it('zeigt eine neue Meldung über den vorhandenen, die älteste zuunterst', async () => {
    await open()

    for (const message of ['Erste', 'Zweite', 'Dritte']) actions.toast(message)
    await settled()

    expect(messages()).toEqual(['Dritte', 'Zweite', 'Erste'])
    const boxes = $$('.toast').map((entry) => entry.getBoundingClientRect())
    expect(boxes[0]?.bottom).toBeLessThan(boxes[1]?.top ?? 0)
    expect(boxes[1]?.bottom).toBeLessThan(boxes[2]?.top ?? 0)
    expect(Math.round(window.innerHeight - (boxes[2]?.bottom ?? 0))).toBe(18)
  })

  it('lässt jede Meldung nach ihrer eigenen Zeit verschwinden', async () => {
    await open()
    actions.toast('Erste')
    await settled()
    actions.toast('Zweite')
    await settled()
    // Die zweite Meldung stellt die Frist der ersten nicht neu
    expect(timers).toHaveLength(2)

    timers[0]?.run()
    await settled()
    expect(messages()).toEqual(['Zweite'])

    timers[1]?.run()
    await settled()
    expect(messages()).toEqual([])
    expect(actions.isToastShown).toBe(false)
  })

  it('lässt einen Fehler stehen, bis er geschlossen wird', async () => {
    await open()
    actions.toast('Fehler', { isError: true })
    actions.toast('Gespeichert')
    await settled()
    expect(timers).toHaveLength(1)
    timers[0]?.run()
    await settled()

    expect(messages()).toEqual(['Fehler'])
    expect(toastOf('Fehler').getAttribute('role')).toBe('alert')
    await press('Fehler', 'button.x')
    expect(messages()).toEqual([])
  })

  it('führt mit jedem Knopf die Aktion der eigenen Meldung aus und nimmt nur diese weg', async () => {
    const calls: string[] = []
    const options = (name: string) => ({
      undo: () => void calls.push(`zurück ${name}`),
      more: { label: 'Anzeigen', run: () => void calls.push(`zeigen ${name}`) },
    })
    await open()
    for (const name of ['A', 'B', 'C']) actions.toast(name, options(name))
    await settled()

    await press('A', '[data-act="undo"]')
    expect(messages()).toEqual(['C', 'B'])
    await press('B', '[data-act="more"]')

    expect(messages()).toEqual(['C'])
    expect(calls).toEqual(['zurück A', 'zeigen B'])
  })

  it('ergänzt die gemeinte Meldung, auch wenn inzwischen eine neue kam', async () => {
    await open()
    const first = actions.toast('Erste')
    actions.toast('Zweite')
    await settled()

    actions.extendToast(first, { list: { title: 'Bleiben:', lines: ['Di', 'Mi'] } })
    await settled()

    expect(toastOf('Erste').querySelectorAll('li')).toHaveLength(2)
    expect(toastOf('Zweite').querySelector('.tl')).toBeNull()
    // Nur die Zeit der ergänzten Meldung beginnt von vorn
    expect(timers).toHaveLength(3)
  })
})

describe('Bleibende Meldung', () => {
  const kept = (calls: string[]) => ({
    keep: { onDiscard: () => void calls.push('verworfen') },
    more: { label: 'Zurückholen', run: () => void calls.push('zurückgeholt') },
  })

  it('verschwindet nie von selbst, neue erscheinen darüber', async () => {
    await open()
    actions.toast('Bleibt', kept([]))
    await settled()
    expect(timers).toHaveLength(0)

    actions.toast('Neu')
    await settled()
    expect(messages()).toEqual(['Neu', 'Bleibt'])
    timers[0]?.run()
    await settled()

    expect(messages()).toEqual(['Bleibt'])
    expect(toastOf('Bleibt').getAttribute('role')).toBe('status')
  })

  it('führt ihren eigenen Knopf aus, ohne sie als verworfen zu melden', async () => {
    const calls: string[] = []
    await open()
    actions.toast('Bleibt', kept(calls))
    await settled()

    expect(toastOf('Bleibt').querySelector('[data-act="more"]')?.textContent).toBe('Zurückholen')
    await press('Bleibt', '[data-act="more"]')

    expect(calls).toEqual(['zurückgeholt'])
    expect(messages()).toEqual([])
  })

  it('meldet dem Aufrufer, wenn sie mit × verworfen wird', async () => {
    const calls: string[] = []
    await open()
    actions.toast('Bleibt', kept(calls))
    await settled()

    await press('Bleibt', 'button.x')

    expect(calls).toEqual(['verworfen'])
    expect(messages()).toEqual([])
  })

  it('lässt sich vom Aufrufer über die Kennung entfernen, ohne Rückruf', async () => {
    const calls: string[] = []
    await open()
    const id = actions.toast('Bleibt', kept(calls))
    actions.toast('Andere')
    await settled()

    actions.dismissToast(id)
    await settled()

    expect(messages()).toEqual(['Andere'])
    expect(calls).toEqual([])
  })

  it('ist hellgelb und auf jeder gewählten Farbe lesbar, samt Knopf und ×', async () => {
    const toast = { id: 1, message: 'Bleibt', about: [], isError: false, ...kept([]) }
    const show = async (keptColor: string | null) => {
      render(
        <ToastStack toasts={[toast]} seconds={5} keptColor={keptColor} onDismiss={() => {}} />,
        root,
      )
      await settled()
      const box = getComputedStyle(toastOf('Bleibt')).backgroundColor
      const inks = $$('.toast .msg, .toast button').map((part) => getComputedStyle(part).color)
      expect(inks).toHaveLength(3)
      for (const ink of inks) expect(contrast(box, ink)).toBeGreaterThanOrEqual(4.5)
      return box
    }

    expect(await show(null)).toBe('rgb(255, 248, 197)')
    expect(await show('#1a2b3c')).toBe('rgb(26, 43, 60)')
    expect(await show('#7a7a7a')).toBe('rgb(122, 122, 122)')
  })
})

describe('Viele Meldungen auf wenig Platz', () => {
  const long = 'Ein langer Satz, der in einem schmalen Fenster auf mehrere Zeilen umbricht'
  const shells = {
    'im Kalender': undefined,
    'im Mail-Fenster': <div class="mailwin" />,
    'bei den Erinnerungen': <div class="remwin" />,
  }

  for (const [place, shell] of Object.entries(shells)) {
    for (const [width, height] of [
      [360, 150],
      [360, 420],
    ] as const) {
      it(`bleibt jede erreichbar, nichts ragt hinaus: ${place}, ${width} × ${height}`, async () => {
        await inViewport(width, height, async () => {
          await open(shell)
          for (let index = 0; index < 12; index += 1)
            actions.toast(`${index} ${long} ${'x'.repeat(80)}`, { isError: true })
          await settled()

          expect($$('.toast')).toHaveLength(12)
          const stack = root.querySelector('.toasts')?.getBoundingClientRect()
          expect(stack?.top).toBeGreaterThanOrEqual(0)
          expect(stack?.bottom).toBeLessThanOrEqual(height)
          // Die neueste ist ohne Blättern zu sehen
          expect($$('.toast')[0]?.getBoundingClientRect().top).toBeGreaterThanOrEqual(0)
          for (const toast of $$('.toast')) {
            const close = toast.querySelector<HTMLElement>('button.x')
            // Wie mit der Tabulatortaste: Der Fokus holt den Knopf ins Bild
            close?.focus()
            const box = close?.getBoundingClientRect()
            expect(box?.top).toBeGreaterThanOrEqual(0)
            expect(box?.bottom).toBeLessThanOrEqual(height)
            expect(toast.getBoundingClientRect().left).toBeGreaterThanOrEqual(0)
            expect(toast.getBoundingClientRect().right).toBeLessThanOrEqual(width)
            expect(toast.scrollWidth).toBeLessThanOrEqual(toast.clientWidth)
          }
        })
      })
    }
  }

  it('lässt Klicks neben den Meldungen zum Kalender durch', async () => {
    await open(<div data-under style="position:fixed;inset:0" />)
    actions.toast('Kurz')
    actions.toast(long)
    await settled()

    const box = toastOf('Kurz').getBoundingClientRect()
    const beside = document.elementFromPoint(box.left - 10, box.top + box.height / 2)
    expect(beside?.hasAttribute('data-under')).toBe(true)
  })
})
