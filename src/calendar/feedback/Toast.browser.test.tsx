// Wie lange eine Meldung mit «Rückgängig» stehen bleibt (Einstellung «Anzeigedauer»).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { item } from '../../../tests/support/items'
import { at, type RenderedApp, renderApp } from '../../../tests/support/render-app'

let app: RenderedApp
afterEach(() => {
  app?.unmount()
  vi.restoreAllMocks()
})

const task = () =>
  item({ id: 'rueckruf', type: 'task', title: 'Rückruf', startMs: at(12, 8), endMs: at(12, 9) })

/** Die Fristen, die beim Abhaken gesetzt wurden, in Millisekunden */
async function delaysOfToast(settings: { toastSeconds?: number } = {}): Promise<unknown[]> {
  app = await renderApp({ items: [task()], settings })
  const timers = vi.spyOn(window, 'setTimeout')
  await app.click('.blk[data-item="rueckruf"] .cb')
  expect(app.text('.toast .msg')).toBe('Erledigt: Rückruf')
  return timers.mock.calls.map(([, delay]) => delay)
}

describe('Anzeigedauer der Meldung', () => {
  it('bleibt ohne eigene Wahl fünf Sekunden stehen', async () => {
    expect(await delaysOfToast()).toContain(5000)
  })

  it('bleibt so lange stehen, wie eingestellt ist', async () => {
    const delays = await delaysOfToast({ toastSeconds: 15 })
    expect(delays).toContain(15_000)
    expect(delays).not.toContain(5000)
  })
})
