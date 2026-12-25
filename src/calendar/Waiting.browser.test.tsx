// «wartet auf …» ist überall zu sehen, wo die Aufgabe steht (K6.3, V172): gedämpft, mit Sanduhr.
import { afterEach, describe, expect, it } from 'vitest'
import { item } from '../../tests/support/items'
import { at, type RenderedApp, renderApp } from '../../tests/support/render-app'

let app: RenderedApp
afterEach(() => app?.unmount())

const WAITING = {
  to: ['Erika Muster <erika@example.org>', 'max@example.org'],
  sinceMs: at(11, 14),
  form: 'ics' as const,
}
const SHORT = 'wartet auf Erika Muster, max@example.org'
const chore = (more: Parameters<typeof item>[0] = {}) =>
  item({
    id: 'belege',
    type: 'task',
    title: 'Belege',
    startMs: at(12, 8),
    endMs: at(12, 8, 30),
    waiting: WAITING,
    ...more,
  })
const mark = (selector: string) => app.$(`${selector} [data-mark="waiting"]`)

describe('«wartet auf …» in den Ansichten und in der Aufgabenliste', () => {
  it('zeigt an der Aufgabe in der Woche die Sanduhr; der Hinweis nennt, auf wen', async () => {
    app = await renderApp({ items: [chore()] })

    expect(mark('.blk[data-item="belege"]')?.getAttribute('title')).toBe(SHORT)
    expect(mark('.blk[data-item="belege"]')?.querySelector('svg')).not.toBeNull()
    expect(app.$('.blk[data-item="belege"]')?.getAttribute('title')).toContain(SHORT)
  })

  it('schreibt es in der Aufgabenliste aus', async () => {
    app = await renderApp({ items: [chore({ startMs: null, endMs: null })] })

    expect(mark('.card[data-item="belege"]')?.textContent).toBe(SHORT)
  })

  it('zeigt nichts ohne Zuweisung, bei einer erledigten Aufgabe und bei einem Termin', async () => {
    app = await renderApp({
      items: [
        chore({ id: 'ohne', waiting: null }),
        chore({ id: 'fertig', isCompleted: true, startMs: at(12, 10), endMs: at(12, 10, 30) }),
        chore({ id: 'termin', type: 'event', startMs: at(12, 13), endMs: at(12, 14) }),
      ],
    })

    expect(app.$$('[data-item]').length).toBeGreaterThanOrEqual(3)
    expect(app.$('[data-mark="waiting"]')).toBeNull()
  })
})

describe('«wartet auf …» im Bereich Heute', () => {
  it('steht in der Zeile und rechts beim gewählten Eintrag', async () => {
    app = await renderApp({ items: [chore()], settings: { startArea: 'today' } })

    expect(mark('.hrow[data-id="belege"]')?.textContent).toBe(SHORT)
    await app.click('.hrow[data-id="belege"] [data-act="select"]')
    expect(mark('.hd')?.textContent).toBe(SHORT)
  })

  it('bleibt überfällig, auch wenn sie wartet', async () => {
    app = await renderApp({
      items: [chore({ startMs: at(11, 8), endMs: at(11, 8, 30) })],
      settings: { startArea: 'today' },
    })

    expect(app.$('.hrow[data-id="belege"] .tm.late')).not.toBeNull()
    expect(mark('.hrow[data-id="belege"]')?.textContent).toBe(SHORT)
  })
})

describe('«wartet auf …» im Erinnerungsfenster', () => {
  it('steht unter der Zeit', async () => {
    const due = chore({ reminders: [{ minutesBefore: 15 }] })
    app = await renderApp({ width: 380, height: 600, items: [{ ...due }], reminders: [due] })

    expect(mark('.rem')?.textContent).toBe(SHORT)
  })
})
