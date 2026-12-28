import { afterEach, describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import { calendar, item } from '../../../tests/support/items'
import { at, type RenderedApp, renderApp } from '../../../tests/support/render-app'

let app: RenderedApp
afterEach(() => app?.unmount())

const HOUR_PX = 44
const px = (value: string) => Math.round(Number.parseFloat(value))

describe('Woche im Bereich Planen', () => {
  it('zeigt die laufende Woche mit Kalenderwoche und markiert heute', async () => {
    app = await renderApp({ settings: { dayMonthName: false } })

    expect(app.text('.tb .ttl')).toBe('11. – 17. Januar 2027 · KW 2')
    expect(app.$$('.wkh .dh').map((day) => day.textContent)).toEqual([
      'Mo11',
      'Di12',
      'Mi13',
      'Do14',
      'Fr15',
      'Sa16',
      'So17',
    ])
    expect(app.text('.wkh .dh.today')).toBe('Di12')
    expect(app.$('.tgc.today .now')).not.toBeNull()
  })

  it('setzt einen Termin an seine Uhrzeit, mit Titel und Zeit', async () => {
    app = await renderApp({
      items: [
        item({
          id: 'a',
          title: 'Offerte besprechen',
          startMs: at(12, 8, 30),
          endMs: at(12, 9, 30),
        }),
      ],
    })

    const block = app.$('.blk[data-item="a"]')
    expect(block?.closest<HTMLElement>('.tgc')?.dataset.date).toBe('2027-01-12')
    expect(px(block?.style.top ?? '')).toBe(8.5 * HOUR_PX)
    expect(px(block?.style.height ?? '')).toBe(HOUR_PX - 1)
    expect(block?.querySelector('.bt')?.textContent).toBe('Offerte besprechen')
    expect(block?.querySelector('.tm')?.textContent).toBe('08:30–09:30')
  })

  it('zeigt alle 24 Stunden und beginnt den Blick am Morgen', async () => {
    app = await renderApp()

    const scroller = app.$('.tgs')
    expect(app.$$('.tgh span').length).toBe(23)
    expect(px(app.$('.tgc')?.style.height ?? '')).toBe(24 * HOUR_PX)
    // Die Beschriftung «07:00» ist ganz zu lesen, nicht halb unter der Zeile «ganztägig» (V100)
    const label = app.$$('.tgh span').find((span) => span.textContent === '07:00')
    const top = scroller?.getBoundingClientRect().top ?? 0
    expect(label?.getBoundingClientRect().top).toBeGreaterThanOrEqual(top)
    expect((scroller?.scrollTop ?? 0) / HOUR_PX).toBeGreaterThan(6.5)
  })

  it('stellt Termine, die sich überschneiden, nebeneinander', async () => {
    app = await renderApp({
      items: [
        item({ id: 'a', startMs: at(14, 13), endMs: at(14, 14) }),
        item({ id: 'b', startMs: at(14, 13, 30), endMs: at(14, 14, 30) }),
      ],
    })

    const [a, b] = [app.$('.blk[data-item="a"]'), app.$('.blk[data-item="b"]')]
    const [ra, rb] = [a?.getBoundingClientRect(), b?.getBoundingClientRect()]
    expect(ra && rb && ra.right <= rb.left + 1).toBe(true)
    expect(Math.round(ra?.width ?? 0)).toBe(Math.round(rb?.width ?? -1))
  })

  it('zieht Ganztägiges als durchgehenden Balken über die Tage', async () => {
    app = await renderApp({
      items: [
        item({ id: 'ski', title: 'Skiweekend', startMs: at(16), endMs: at(18), isAllDay: true }),
      ],
    })

    const bar = app.$('.wka .bar[data-item="ski"]')
    expect(bar?.style.gridColumn).toBe('6 / span 2')
    expect(bar?.textContent).toBe('Skiweekend')
    expect(app.$('.tg .blk')).toBeNull()
  })

  it('zeigt Aufgaben mit Kästchen und Termine ohne', async () => {
    app = await renderApp({
      items: [
        item({ id: 't', type: 'task', startMs: at(12, 11), endMs: at(12, 11, 15) }),
        item({ id: 'e', startMs: at(12, 14), endMs: at(12, 15) }),
        item({ id: 'd', type: 'task', isCompleted: true, startMs: at(13, 11), endMs: at(13, 12) }),
      ],
      settings: { completedShown: true },
    })

    expect(app.$('.blk[data-item="t"] .cb')).not.toBeNull()
    expect(app.$('.blk[data-item="t"]')?.classList.contains('tk')).toBe(true)
    expect(app.$('.blk[data-item="e"] .cb')).toBeNull()
    expect(app.$('.blk[data-item="d"]')?.classList.contains('done')).toBe(true)
  })

  it('färbt jeden Eintrag in der Farbe seines Kalenders', async () => {
    app = await renderApp({
      items: [item({ id: 'p', calendarId: 'private' })],
      calendars: [calendar(), calendar({ id: 'private', color: '#1a7f37' })],
    })

    expect(app.$('.blk[data-item="p"]')?.style.getPropertyValue('--c')).toBe('#1a7f37')
  })

  it('kennzeichnet schreibgeschützte Einträge', async () => {
    app = await renderApp({ items: [item({ id: 'r', isReadOnly: true })] })

    const block = app.$('.blk[data-item="r"]')
    expect(block?.classList.contains('ro')).toBe(true)
    expect(block?.getAttribute('title')).toContain('Schreibgeschützt')
  })

  it('blättert wochenweise und kehrt mit «Heute» zurück', async () => {
    app = await renderApp({ items: [item({ id: 'n', startMs: at(19, 9), endMs: at(19, 10) })] })

    await app.click('.tb [aria-label="Weiter"]')
    expect(app.text('.tb .ttl')).toBe('18. – 24. Januar 2027 · KW 3')
    expect(app.$('.blk[data-item="n"]')).not.toBeNull()

    await app.click('.tb [aria-label="Zurück"]')
    await app.click('.tb [aria-label="Zurück"]')
    expect(app.text('.tb .ttl')).toBe('4. – 10. Januar 2027 · KW 1')

    await app.click('.tb .nav-today')
    expect(app.text('.tb .ttl')).toBe('11. – 17. Januar 2027 · KW 2')
  })

  it('zeigt eine Änderung aus Thunderbird ohne Zutun', async () => {
    app = await renderApp()
    const added = item({ id: 'neu', startMs: at(13, 9), endMs: at(13, 10) })
    app.source.items.push(added)

    app.source.emit({ what: 'added', item: added })
    await app.settled()

    expect(app.$('.blk[data-item="neu"]')).not.toBeNull()
  })

  it('sagt, wenn sich ein Kalender nicht lesen liess', async () => {
    // Ohne Seitenleiste, denn die Monatsleiste hätte die nächste Woche schon gelesen
    app = await renderApp({
      calendars: [calendar({ name: 'Nextcloud' })],
      settings: { sidebarShown: false },
    })
    app.source.getItems = async () => [{ calendarId: 'work', items: [], durationMs: 1, error: 'x' }]

    await app.click('.tb [aria-label="Weiter"]')

    expect(app.text('.notice')).toContain('Nextcloud')
  })

  it('zeichnet vorläufig zugesagte und unbeantwortete Einladungen gestrichelt (V42, V151)', async () => {
    const invitation = (
      id: string,
      hour: number,
      ownStatus: 'accepted' | 'tentative' | 'pending',
    ) => item({ id, startMs: at(12, hour), endMs: at(12, hour + 1), isInvitation: true, ownStatus })
    app = await renderApp({
      items: [
        invitation('zu', 9, 'accepted'),
        invitation('vor', 11, 'tentative'),
        invitation('offen', 13, 'pending'),
      ],
    })

    const isDashed = (id: string) => app.$(`.blk[data-item="${id}"]`)?.classList.contains('tent')
    expect([isDashed('zu'), isDashed('vor'), isDashed('offen')]).toEqual([false, true, true])
  })

  it('zeigt eine Einladung nicht, die der User abgesagt hat (V151)', async () => {
    app = await renderApp({
      items: [
        item({ id: 'ab', isInvitation: true, ownStatus: 'declined' }),
        item({ id: 'da', startMs: at(12, 14), endMs: at(12, 15) }),
      ],
    })

    expect(app.$$('.blk').map((block) => block.dataset.item)).toEqual(['da'])
  })
})

describe('Woche in einem schmalen Fenster', () => {
  const shown = (element: Element) => getComputedStyle(element).display !== 'none'
  const heads = () =>
    app.$$('.wkh .dh').map((head) => ({
      hasWeekday: shown(head.querySelector('.wd') as Element),
      isInside:
        (head.querySelector('b')?.getBoundingClientRect().right ?? 0) <=
        head.getBoundingClientRect().right,
    }))
  /** Stellt auch das Fenster des Browsers so breit, damit die Regeln für schmale Fenster greifen */
  async function narrow(width: number, run: () => Promise<void>) {
    const before = { width: window.innerWidth, height: window.innerHeight }
    await page.viewport(width, 800)
    try {
      app = await renderApp({ width })
      await run()
    } finally {
      await page.viewport(before.width, before.height)
    }
  }

  it('zeigt bei genug Platz Wochentag und Zahl', async () => {
    app = await renderApp({ settings: { dayMonthName: false } })

    expect(heads()).toEqual(Array(7).fill({ hasWeekday: true, isInside: true }))
  })

  it('lässt in schmalen Spalten den Wochentag weg; die Zahl bleibt im Kopf (V202)', async () => {
    // Im schmalen Fenster ist die Aufgabenliste zu; hier ist nur die Seite schmal, nicht das Fenster
    app = await renderApp({ width: 700, settings: { taskListShown: false, dayMonthName: false } })

    expect(heads()).toEqual(Array(7).fill({ hasWeekday: false, isInside: true }))
  })

  it('legt das seitliche Feld unter 1180 px über die Woche, statt sie zu quetschen (V199)', async () => {
    await narrow(1100, async () => {
      const width = () => app.$('.wkh')?.getBoundingClientRect().width
      const before = width()

      await app.click('.tb [data-act="new-event"]')

      expect(getComputedStyle(app.$('.panel') as Element).position).toBe('absolute')
      expect(width()).toBe(before)
    })
  })

  it('stellt das Feld ab 1180 px neben die Woche', async () => {
    await narrow(1180, async () => {
      await app.click('.tb [data-act="new-event"]')

      expect(getComputedStyle(app.$('.panel') as Element).position).not.toBe('absolute')
    })
  })

  it('lässt die Seitenleiste bis 900 px an ihrem Platz', async () => {
    await narrow(1100, async () => {
      expect(getComputedStyle(app.$('.side') as Element).position).not.toBe('absolute')
    })
  })
})
