import { describe, expect, it } from 'vitest'
import { REMINDER_WINDOW, type ReminderWindowApi, showReminders } from './reminder-window'

function fakeApi({
  isTakeoverOn = true,
  due = 1,
  remembered = null as number | null,
  isStillOpen = true,
} = {}) {
  const log: unknown[][] = []
  let windowId = remembered
  const api: ReminderWindowApi = {
    isTakeoverOn: async () => isTakeoverOn,
    dueCount: async () => due,
    openWindow: async (options) => {
      log.push(['openWindow', options])
      return 7
    },
    raiseWindow: async (id) => {
      log.push(['raiseWindow', id])
      return isStillOpen
    },
    rememberedWindow: async () => windowId,
    rememberWindow: async (id) => {
      windowId = id
      log.push(['rememberWindow', id])
    },
  }
  return { api, log }
}

describe('Fenster der Erinnerungen (V77, V139)', () => {
  it('öffnet ein kleines Fenster mit der Seite der Erinnerungen und merkt es sich', async () => {
    const { api, log } = fakeApi()

    await showReminders(api)

    expect(log).toEqual([
      [
        'openWindow',
        { type: 'popup', url: 'calendar/calendar.html?reminders=1', ...REMINDER_WINDOW },
      ],
      ['rememberWindow', 7],
    ])
    expect(REMINDER_WINDOW.width).toBeLessThanOrEqual(420)
  })

  it('erscheint nur, solange die Übernahme eingeschaltet ist: Sonst meldet Thunderbird selbst', async () => {
    const { api, log } = fakeApi({ isTakeoverOn: false })

    await showReminders(api)

    expect(log).toEqual([])
  })

  it('öffnet nichts, wenn nichts fällig ist', async () => {
    const { api, log } = fakeApi({ due: 0 })

    await showReminders(api)

    expect(log).toEqual([])
  })

  it('bleibt bei einem einzigen Fenster: Kommt eine Erinnerung dazu, kommt es nach vorn', async () => {
    const { api, log } = fakeApi({ remembered: 5 })

    await showReminders(api)

    expect(log).toEqual([['raiseWindow', 5]])
  })

  it('öffnet ein neues, wenn das frühere inzwischen zu ist', async () => {
    const { api, log } = fakeApi({ remembered: 5, isStillOpen: false })

    await showReminders(api)

    expect(log.map(([name]) => name)).toEqual(['raiseWindow', 'openWindow', 'rememberWindow'])
  })

  it('öffnet auch bei zwei Meldungen kurz nacheinander nur ein Fenster', async () => {
    const { api, log } = fakeApi()

    await Promise.all([showReminders(api), showReminders(api)])

    expect(log.map(([name]) => name)).toEqual(['openWindow', 'rememberWindow', 'raiseWindow'])
  })
})
