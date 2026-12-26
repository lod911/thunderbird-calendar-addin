import { afterEach, describe, expect, it } from 'vitest'
import { calendar, item } from '../../tests/support/items'
import { at, type RenderedApp, renderApp } from '../../tests/support/render-app'

let app: RenderedApp
afterEach(() => app?.unmount())

const title = () => (app.$('.panel [data-f="title"]') as HTMLInputElement | null)?.value ?? null
const later = () =>
  item({ id: 'offerte', title: 'Offerte senden', startMs: at(27, 8), endMs: at(27, 8, 30) })

describe('Wünsche an den alten Kalender kommen im Kalender-Tab an (V180)', () => {
  it('zeigt für den alten Aufgaben-Tab den Bereich Planen mit der Aufgabenliste', async () => {
    app = await renderApp({ settings: { startArea: 'today', taskListShown: false } })
    expect(app.$('main.area')?.getAttribute('data-area')).toBe('today')

    await app.command({ kind: 'tasks' })

    expect(app.$('main.area')?.getAttribute('data-area')).toBe('plan')
    // Die Aufgabenliste steht seit K8.4 rechts
    expect(app.$('.tasks')).not.toBeNull()
    expect(app.settings().taskListShown).toBe(true)
  })

  it('zeigt einen Eintrag in seiner Woche, gewählt und mit offenem Feld', async () => {
    app = await renderApp({ items: [later()] })
    expect(app.$('.panel')).toBeNull()

    await app.show(later(), 'plan', true)

    expect(app.text('.tb .ttl')).toBe('25. – 31. Januar 2027 · KW 4')
    expect(app.$('[data-item="offerte"]')?.classList.contains('sel')).toBe(true)
    expect(title()).toBe('Offerte senden')
  })

  it('öffnet das Feld nur einmal: Wer es schliesst, bekommt es nicht wieder', async () => {
    app = await renderApp({ items: [later()] })
    await app.show(later(), 'plan', true)

    await app.click('.panel [data-act="cancel"]')
    await app.settled()

    expect(app.$('.panel')).toBeNull()
  })

  it('zeigt einen Eintrag aus einem schreibgeschützten Kalender nur zum Ansehen', async () => {
    const locked = item({
      id: 'feiertag',
      calendarId: 'fest',
      title: 'Berchtoldstag',
      startMs: at(14, 9),
      endMs: at(14, 10),
      isReadOnly: true,
    })
    app = await renderApp({
      items: [locked],
      calendars: [calendar(), calendar({ id: 'fest', name: 'Feiertage', isReadOnly: true })],
    })

    await app.show(locked, 'plan', true)

    expect(app.$('.panel')).not.toBeNull()
    expect(app.$('.panel [data-act="save"]')).toBeNull()
  })

  it('lässt das Feld zu, wenn nur «Im Kalender zeigen» verlangt ist', async () => {
    app = await renderApp({ items: [later()] })

    await app.show(later())

    expect(app.$('[data-item="offerte"]')?.classList.contains('sel')).toBe(true)
    expect(app.$('.panel')).toBeNull()
  })
})

const TAKEN = { isTakenOver: true, missing: [], total: 15 }
const FAILED = { isTakenOver: false, missing: ['tab:tasks', '#tasksButton'], total: 15 }
const FAILED_NOTE = '[data-note="takeover-failed"]'
const FIRST_NOTE = '[data-note="takeover-first"]'

describe('Hinweis bei gescheiterter Selbstprüfung (V81)', () => {
  it('steht oben im Kalender-Tab, über der Kopfzeile', async () => {
    app = await renderApp({ takeover: FAILED })

    expect(app.text(`${FAILED_NOTE} .msg`)).toBe(
      'Linus-Kalender kann Thunderbirds Kalender in dieser Version von Thunderbird nicht ersetzen (2 von 15 Stellen fehlen). Der alte Kalender bleibt sichtbar.',
    )
    const note = app.$(FAILED_NOTE)?.getBoundingClientRect()
    const header = app.$('.tb')?.getBoundingClientRect()
    expect(note?.bottom).toBeLessThanOrEqual(header?.top ?? 0)
    expect(app.$(FAILED_NOTE)?.getAttribute('role')).toBe('status')
  })

  it('nennt mit «Einzelheiten» die Stellen, die in Thunderbird fehlen', async () => {
    app = await renderApp({ takeover: FAILED })
    expect(app.$(`${FAILED_NOTE} ul`)).toBeNull()
    expect(app.text(`${FAILED_NOTE} [data-act="details"]`)).toBe('Einzelheiten')

    await app.click(`${FAILED_NOTE} [data-act="details"]`)

    expect(app.text(`${FAILED_NOTE} .lead`)).toBe('In Thunderbird nicht gefunden:')
    expect(app.$$(`${FAILED_NOTE} li`).map((entry) => entry.textContent)).toEqual([
      'tab:tasks',
      '#tasksButton',
    ])
    expect(app.$(`${FAILED_NOTE} [data-act="details"]`)?.getAttribute('aria-expanded')).toBe('true')
  })

  it('schweigt, wenn übernommen ist, noch nichts feststeht oder das Alte gewollt sichtbar ist', async () => {
    app = await renderApp({ takeover: { ...TAKEN }, settings: { takeoverNoticed: true } })
    expect(app.$(FAILED_NOTE)).toBeNull()
    app.unmount()
    app = await renderApp({ takeover: null })
    expect(app.$(FAILED_NOTE)).toBeNull()
    app.unmount()
    app = await renderApp({
      takeover: { isTakenOver: false, missing: [], total: 0 },
      settings: { showOld: true },
    })
    expect(app.$(FAILED_NOTE)).toBeNull()
  })

  it('erscheint, sobald der Hintergrund das Scheitern meldet', async () => {
    app = await renderApp({ takeover: null })

    await app.setTakeover(FAILED)

    expect(app.$(FAILED_NOTE)).not.toBeNull()
  })
})

describe('Einmaliger Hinweis nach dem ersten Start mit der Übernahme (V182)', () => {
  it('sagt, dass Linus-Kalender Thunderbirds Kalender ersetzt und wie es zurückgeht', async () => {
    app = await renderApp({ takeover: TAKEN })

    expect(app.text(`${FIRST_NOTE} .msg`)).toBe(
      'Linus-Kalender ersetzt jetzt Thunderbirds Kalender. Zurück geht es in den Einstellungen mit «Alles Alte wieder einblenden».',
    )
    expect(app.text(`${FIRST_NOTE} [data-act="noticed"]`)).toBe('Verstanden')
  })

  it('verschwindet mit «Verstanden» und kommt nicht wieder', async () => {
    app = await renderApp({ takeover: TAKEN })

    await app.click(`${FIRST_NOTE} [data-act="noticed"]`)

    expect(app.$(FIRST_NOTE)).toBeNull()
    expect(app.settings().takeoverNoticed).toBe(true)
  })

  it('erscheint nicht, solange nicht übernommen ist, und nicht mehr, wenn er gelesen ist', async () => {
    app = await renderApp({ takeover: null })
    expect(app.$(FIRST_NOTE)).toBeNull()
    app.unmount()
    app = await renderApp({ takeover: FAILED })
    expect(app.$(FIRST_NOTE)).toBeNull()
    app.unmount()
    app = await renderApp({ takeover: TAKEN, settings: { takeoverNoticed: true } })
    expect(app.$(FIRST_NOTE)).toBeNull()
  })
})

describe('Schalter «Alles Alte wieder einblenden» (V182)', () => {
  const BOX = '[role="dialog"].setd [data-row="showOld"]'
  const box = () => app.$<HTMLInputElement>(`${BOX} input[type="checkbox"]`)
  async function opened(options: Parameters<typeof renderApp>[0] = {}): Promise<void> {
    app = await renderApp(options)
    await app.click('.tb [data-act="settings"]')
  }

  it('steht in «Allgemein» zuunterst, mit der erklärenden Zeile', async () => {
    await opened({ takeover: TAKEN })

    expect(app.text(`${BOX} label`)).toBe('Alles Alte wieder einblenden')
    expect(app.text(`${BOX} .sub`)).toBe(
      'Zeigt Thunderbirds eigenen Kalender und die Aufgaben wieder an. Linus-Kalender bleibt daneben benutzbar.',
    )
    expect(box()?.checked).toBe(false)
    const rows = app.$$('[role="dialog"].setd [role="tabpanel"] > *')
    expect(rows.at(-1)?.getAttribute('data-row')).toBe('showOld')
  })

  it('wirkt sofort und in beide Richtungen', async () => {
    await opened({ takeover: TAKEN })

    await app.click(`${BOX} input`)
    expect(app.settings().showOld).toBe(true)
    expect(box()?.checked).toBe(true)

    await app.click(`${BOX} input`)
    expect(app.settings().showOld).toBe(false)
    expect(box()?.checked).toBe(false)
  })

  it('ist gesperrt, wenn die Selbstprüfung gescheitert ist; der Grund steht daneben', async () => {
    await opened({ takeover: FAILED })

    expect(box()?.disabled).toBe(true)
    expect(box()?.checked).toBe(true)
    expect(app.text(`${BOX} .sub`)).toBe(
      'Zeigt Thunderbirds eigenen Kalender und die Aufgaben wieder an. Linus-Kalender bleibt daneben benutzbar. Gesperrt: In dieser Version von Thunderbird kann Linus-Kalender den alten Kalender nicht ersetzen.',
    )
    expect(box()?.getAttribute('aria-describedby')).toBe(app.$(`${BOX} .sub`)?.id)
  })

  it('ist frei, solange nichts gescheitert ist', async () => {
    await opened({ takeover: null })

    expect(box()?.disabled).toBe(false)
    expect(app.text(`${BOX} .sub`)).not.toContain('Gesperrt')
  })
})
