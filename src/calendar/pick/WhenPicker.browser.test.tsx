import { afterEach, describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import { item } from '../../../tests/support/items'
import {
  centerOf,
  dragTo,
  moveTo,
  type Point,
  press,
  release,
} from '../../../tests/support/pointer'
import { at, type RenderedApp, renderApp } from '../../../tests/support/render-app'

let app: RenderedApp
afterEach(() => {
  app?.unmount()
  for (const stray of document.querySelectorAll('.ghost')) stray.remove()
  document.body.classList.remove('dragging')
})

const HOUR_PX = 44
const element = (selector: string): HTMLElement => {
  const found = app.$(selector) as HTMLElement | null
  if (!found) throw new Error(`Nicht gefunden: ${selector}`)
  return found
}
const modifies = () => app.source.callsOf('modifyItem').map((args) => args.slice(1))
const meeting = () =>
  item({ id: 'sitzung', title: 'Sitzung', startMs: at(12, 9), endMs: at(12, 10) })
const loose = () =>
  item({ id: 'belege', type: 'task', title: 'Belege', startMs: null, endMs: null })

async function dropOn(source: string, target: string | Point): Promise<void> {
  const to = typeof target === 'string' ? centerOf(element(target)) : target
  release(dragTo(element(source), to))
  await app.settled()
}
/** Punkt im Raster des Overlays, `minute` Minuten nach Mitternacht */
function inPicker(date: string, minute: number): Point {
  const rect = element(`.pick .tgc[data-date="${date}"]`).getBoundingClientRect()
  return { x: rect.left + rect.width / 2, y: rect.top + (minute / 60) * HOUR_PX + 2 }
}
async function clickAt(point: Point): Promise<void> {
  moveTo(point)
  const target = document.elementFromPoint(point.x, point.y)
  target?.dispatchEvent(
    new MouseEvent('click', { bubbles: true, clientX: point.x, clientY: point.y }),
  )
  await app.settled()
}
const footer = () => app.$$('.pick .pkf button').map((el: Element) => el.textContent)
const pressed = () => app.text('.pick .pkh .seg [aria-pressed="true"]')

describe('Eintrag auf die Monatsleiste ziehen (E18)', () => {
  it('kündigt beim Ziehen an, was folgt', async () => {
    app = await renderApp({ items: [meeting()] })

    dragTo(element('.blk[data-item="sitzung"]'), centerOf(element('.mini .leg')))
    expect(document.querySelector('.ghost')?.textContent).toBe('Sitzung · Tag wählen')

    moveTo(centerOf(element('.mini .md[data-date="2027-01-20"]')))
    expect(document.querySelector('.ghost')?.textContent).toBe('Sitzung · Zeit wählen')
  })

  it('öffnet das Overlay «Wann?» mit drei Monaten als Schritt 1', async () => {
    app = await renderApp({ items: [meeting()] })

    await dropOn('.blk[data-item="sitzung"]', '.mini .leg')

    expect(modifies()).toEqual([])
    expect(app.$('.pick')?.getAttribute('role')).toBe('dialog')
    expect(app.text('.pick .pkh b')).toBe('Wann?')
    expect(app.text('.pick .pkh .what')).toBe('Termin «Sitzung» · 1 h')
    expect(pressed()).toBe('3 Monate')
    expect(app.text('.pick .pkh .ttl')).toBe('Januar – März 2027')
    expect(app.$$('.pick .hmo h4').map((el: Element) => el.textContent)).toEqual([
      'Januar 2027',
      'Februar 2027',
      'März 2027',
    ])
    // Der Hinweis unten links ist weg (K9.8)
    expect(app.$('.pick .pkf .hint')).toBeNull()
    expect(footer()).toEqual(['Abbrechen'])
  })

  it('zeigt in den drei Monaten, wie voll jeder Tag ist', async () => {
    app = await renderApp({
      items: [
        meeting(),
        item({ startMs: at(32 + 9, 9), endMs: at(32 + 9, 10) }),
        item({ startMs: at(32 + 9, 11), endMs: at(32 + 9, 12) }),
        item({ startMs: at(32 + 9, 14), endMs: at(32 + 9, 15) }),
      ],
    })

    await dropOn('.blk[data-item="sitzung"]', '.mini .leg')

    const day = element('.pick .hc[data-date="2027-02-10"]')
    expect(day.classList.contains('h2')).toBe(true)
    expect(day.querySelector('b')?.textContent).toBe('10')
    expect(day.querySelector('span')?.textContent).toBe('3')
    expect(day.getAttribute('title')).toBe('3 Termine')
    expect(element('.pick .hc[data-date="2027-01-12"]').classList.contains('t')).toBe(true)
  })

  it('führt mit dem Klick auf einen Tag zu Schritt 2: der Uhrzeit', async () => {
    app = await renderApp({ items: [meeting()] })
    await dropOn('.blk[data-item="sitzung"]', '.mini .leg')

    await app.click('.pick .hc[data-date="2027-02-10"]')

    expect(modifies()).toEqual([])
    expect(pressed()).toBe('Tag')
    expect(app.text('.pick .pkh .ttl')).toBe('Mi. 10. Februar 2027')
    expect(app.$$('.pick .tgc').length).toBe(1)
    expect(footer()).toEqual(['Gleiche Zeit 09:00', 'Ganztägig', 'Abbrechen'])
  })

  it('setzt den Eintrag mit dem Klick auf eine Uhrzeit und schliesst', async () => {
    app = await renderApp({ items: [meeting()] })
    await dropOn('.blk[data-item="sitzung"]', '.mini .leg')
    await app.click('.pick .hc[data-date="2027-02-10"]')

    moveTo(inPicker('2027-02-10', 14 * 60 + 10))
    expect(app.text('.pick .pv')).toBe('14:00–15:00')
    await clickAt(inPicker('2027-02-10', 14 * 60 + 10))

    expect(modifies()).toEqual([
      [{ isAllDay: false, startMs: at(32 + 9, 14), endMs: at(32 + 9, 15) }, {}],
    ])
    expect(app.$('.pick')).toBeNull()
    expect(app.text('.toast .msg')).toBe('Verschoben auf Mi. 10. Februar, 14:00–15:00')
  })

  it('überspringt Schritt 1, wenn direkt auf einen Tag der Monatsleiste gezogen wird', async () => {
    app = await renderApp({ items: [meeting()] })

    await dropOn('.blk[data-item="sitzung"]', '.mini .md[data-date="2027-01-20"]')

    expect(pressed()).toBe('Tag')
    expect(app.text('.pick .pkh .ttl')).toBe('Mi. 20. Januar 2027')
    expect(app.$$('.pick .tgc').length).toBe(1)
  })

  it('setzt mit «Gleiche Zeit» und «Ganztägig» ohne Klick ins Raster', async () => {
    app = await renderApp({ items: [meeting()] })
    await dropOn('.blk[data-item="sitzung"]', '.mini .md[data-date="2027-01-14"]')

    await app.click('.pick .pkf [data-pick="same"]')

    expect(modifies()).toEqual([[{ startMs: at(14, 9), endMs: at(14, 10) }, {}]])
    expect(app.$('.pick')).toBeNull()

    // Der Eintrag bleibt in der gezeigten Woche und lässt sich darum nochmals ziehen
    await dropOn('.blk[data-item="sitzung"]', '.mini .md[data-date="2027-01-15"]')
    await app.click('.pick .pkf [data-pick="allday"]')

    expect(modifies()[1]).toEqual([{ isAllDay: true, startMs: at(15), endMs: at(16) }, {}])
  })
})

describe('Ungeplante Aufgabe in eine Tagesspalte ziehen (E7)', () => {
  it('fragt im Overlay nach der Uhrzeit', async () => {
    app = await renderApp({ settings: { startView: 'dayColumns' }, items: [loose()] })
    const list = element('.dl[data-date="2027-01-14"]').getBoundingClientRect()

    dragTo(element('.tasks .card[data-item="belege"]'), { x: list.left + 30, y: list.top + 80 })
    expect(document.querySelector('.ghost')?.textContent).toBe('Belege · Zeit wählen')
    release({ x: list.left + 30, y: list.top + 80 })
    await app.settled()

    expect(app.text('.pick .pkh .what')).toBe('Aufgabe «Belege» · 30 Min')
    expect(pressed()).toBe('Tag')
    expect(app.text('.pick .pkh .ttl')).toBe('Do. 14. Januar 2027')
    expect(footer()).toEqual(['Standardzeit 08:00', 'Ganztägig', 'Abbrechen'])
  })

  it('plant mit «Standardzeit» auf den Beginn aus den Einstellungen', async () => {
    app = await renderApp({ settings: { startView: 'dayColumns' }, items: [loose()] })
    const list = element('.dl[data-date="2027-01-14"]').getBoundingClientRect()
    release(
      dragTo(element('.tasks .card[data-item="belege"]'), { x: list.left + 30, y: list.top + 80 }),
    )
    await app.settled()

    await app.click('.pick .pkf [data-pick="standard"]')

    expect(modifies()).toEqual([
      [{ isAllDay: false, startMs: at(14, 8), endMs: at(14, 8, 30) }, {}],
    ])
    expect(app.text('.toast .msg')).toBe('Geplant auf Do. 14. Januar, 08:00')
  })
})

describe('Freie Zeit im Overlay', () => {
  const open = async (items: ReturnType<typeof item>[]) => {
    app = await renderApp({ items: [meeting(), ...items] })
    await dropOn('.blk[data-item="sitzung"]', '.mini .md[data-date="2027-01-14"]')
  }
  const gaps = () => app.$$('.pick .gap').map((el: Element) => el.textContent)

  it('zeigt freie Zeit grün und beschriftet', async () => {
    await open([item({ title: 'Zahnarzt', startMs: at(14, 10), endMs: at(14, 11) })])

    expect(gaps()).toEqual(['frei 08:00–10:00', 'frei 11:00–17:00'])
    const first = element('.pick .gap')
    expect(first.style.top).toBe(`${8 * HOUR_PX + 1}px`)
    expect(first.style.height).toBe(`${2 * HOUR_PX - 2}px`)
  })

  it('rückt die Beschriftung hinter eine Aufgabe (E19)', async () => {
    await open([item({ type: 'task', title: 'Rückruf', startMs: at(14, 8), endMs: at(14, 9) })])

    expect(gaps()).toEqual(['frei 08:00–17:00'])
    expect(element('.pick .gap').style.paddingTop).toBe(`${HOUR_PX + 2}px`)
  })

  it('zählt den Eintrag, der gesetzt wird, nicht als besetzt', async () => {
    app = await renderApp({ items: [meeting()] })
    await dropOn('.blk[data-item="sitzung"]', '.mini .md[data-date="2027-01-12"]')

    expect(gaps()).toEqual(['frei 08:00–17:00'])
  })

  it('zeigt am Wochenende und in der Vergangenheit keine freie Zeit', async () => {
    await open([])

    await app.click('.pick .pkh [data-view="week"]')

    const withGaps = app
      .$$('.pick .tgc')
      .filter((column: Element) => column.querySelector('.gap'))
      .map((column: Element) => column.getAttribute('data-date'))
    expect(withGaps).toEqual(['2027-01-12', '2027-01-13', '2027-01-14', '2027-01-15'])
  })

  it('warnt im Rahmen, wenn die Uhrzeit einen Termin überschneidet', async () => {
    await open([
      item({ id: 'zahnarzt', title: 'Zahnarzt', startMs: at(14, 10), endMs: at(14, 11) }),
    ])

    moveTo(inPicker('2027-01-14', 10 * 60 + 35))

    expect(app.text('.pick .pv.bad')).toBe('10:30–11:30 · überschneidet: Zahnarzt')
  })
})

describe('Zeitraum im Overlay ziehen (K13.2)', () => {
  /** Drückt auf `from` und zieht bis `to`, ohne loszulassen */
  const pull = (from: Point, to: Point): Point => {
    const target = document.elementFromPoint(from.x, from.y)
    if (!target) throw new Error('Kein Element unter dem Zeiger')
    const rect = target.getBoundingClientRect()
    press(target, { x: from.x - rect.left, y: from.y - rect.top })
    moveTo(to)
    return to
  }
  /** Loslassen samt dem Klick, den der Browser danach meldet */
  const letGo = async (point: Point) => {
    const target = document.elementFromPoint(point.x, point.y)
    release(point)
    target?.dispatchEvent(
      new MouseEvent('click', { bubbles: true, clientX: point.x, clientY: point.y }),
    )
    await app.settled()
  }
  const open = async (items: ReturnType<typeof item>[] = []) => {
    app = await renderApp({ items: [meeting(), ...items] })
    await dropOn('.blk[data-item="sitzung"]', '.mini .md[data-date="2027-01-14"]')
  }

  it('zeigt beim Ziehen die Zeitspanne auf Viertelstunden und setzt sie beim Loslassen', async () => {
    await open()

    const end = pull(inPicker('2027-01-14', 10 * 60), inPicker('2027-01-14', 12 * 60 + 15))
    expect(app.text('.pick .pv')).toBe('10:00–12:15')
    expect(modifies()).toEqual([])
    await letGo(end)

    expect(modifies()).toEqual([
      [{ isAllDay: false, startMs: at(14, 10), endMs: at(14, 12, 15) }, {}],
    ])
    expect(app.$('.pick')).toBeNull()
  })

  it('zieht auch nach oben und bleibt am Tag, an dem gedrückt wurde', async () => {
    await open()
    await app.click('.pick .pkh [data-view="week"]')

    await letGo(pull(inPicker('2027-01-13', 12 * 60), inPicker('2027-01-15', 10 * 60)))

    expect(modifies()).toEqual([[{ isAllDay: false, startMs: at(13, 10), endMs: at(13, 12) }, {}]])
  })

  it('lässt sich über besetzte Zeit ziehen und warnt dabei', async () => {
    await open([
      item({ id: 'zahnarzt', title: 'Zahnarzt', startMs: at(14, 10), endMs: at(14, 11) }),
    ])

    const end = pull(inPicker('2027-01-14', 9 * 60), inPicker('2027-01-14', 12 * 60))
    expect(app.text('.pick .pv.bad')).toBe('09:00–12:00 · überschneidet: Zahnarzt')
    await letGo(end)

    expect(modifies()).toEqual([[{ isAllDay: false, startMs: at(14, 9), endMs: at(14, 12) }, {}]])
  })

  it('wirkt ohne Ziehen wie bisher: ein Klick setzt den Beginn, die Dauer bleibt', async () => {
    await open()
    const point = inPicker('2027-01-14', 14 * 60)

    await letGo(pull(point, { x: point.x + 1, y: point.y + 2 }))

    expect(modifies()).toEqual([[{ isAllDay: false, startMs: at(14, 14), endMs: at(14, 15) }, {}]])
  })

  it('setzt im Feld eines Termins Von und Bis', async () => {
    app = await renderApp({ items: [meeting()] })
    release(press(element('.blk[data-item="sitzung"]')))
    await app.settled()
    await app.click('.panel [data-f="start"]')

    await letGo(pull(inPicker('2027-01-14', 13 * 60), inPicker('2027-01-14', 15 * 60 + 30)))

    expect(app.$('.pick')).toBeNull()
    expect(app.text('.panel [data-f="start"]')).toContain('14. Januar 2027')
    expect(modifies()).toEqual([])
    await app.click('.panel [data-act="save"]')
    expect(modifies()[0]?.[0]).toMatchObject({ startMs: at(14, 13), endMs: at(14, 15, 30) })
  })
})

describe('Overlay «Wann?» bedienen', () => {
  const open = async () => {
    app = await renderApp({ items: [meeting()] })
    await dropOn('.blk[data-item="sitzung"]', '.mini .md[data-date="2027-01-14"]')
  }

  it('wechselt die Ansicht und blättert', async () => {
    await open()

    await app.click('.pick .pkh [aria-label="Weiter"]')
    expect(app.text('.pick .pkh .ttl')).toBe('Fr. 15. Januar 2027')

    await app.click('.pick .pkh [data-view="week"]')
    expect(app.text('.pick .pkh .ttl')).toBe('11. – 17. Januar 2027 · KW 2')
    expect(app.$$('.pick .tgc').length).toBe(7)

    await app.click('.pick .pkh [data-view="month"]')
    await app.click('.pick .pkh [aria-label="Weiter"]')
    expect(app.text('.pick .pkh .ttl')).toBe('Februar 2027')

    await app.click('.pick .pkh .nav-today')
    expect(app.text('.pick .pkh .ttl')).toBe('Januar 2027')
  })

  const wheel = (init: WheelEventInit) => {
    const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init })
    element('.pick .pkb').dispatchEvent(event)
    return event
  }
  const columns = () =>
    app.$$('.pick .tgc').map((column: Element) => column.getAttribute('data-date'))

  it('setzt Uhrzeit und Zeitraum am richtigen Tag, wenn die Woche nicht am Montag beginnt', async () => {
    await open()
    await app.click('.pick .pkh [data-view="week"]')
    for (let day = 0; day < 3; day++) wheel({ deltaY: 100, shiftKey: true })
    await app.settled()
    expect(columns()[0]).toBe('2027-01-14')
    expect(columns().at(-1)).toBe('2027-01-20')

    await clickAt(inPicker('2027-01-19', 14 * 60))
    expect(modifies()).toEqual([[{ isAllDay: false, startMs: at(19, 14), endMs: at(19, 15) }, {}]])
  })

  it('zieht einen Zeitraum am richtigen Tag; das Mausrad verschiebt die Woche dabei nicht', async () => {
    await open()
    await app.click('.pick .pkh [data-view="week"]')
    wheel({ deltaY: 100, shiftKey: true })
    await app.settled()

    const from = inPicker('2027-01-12', 13 * 60)
    const to = inPicker('2027-01-12', 15 * 60)
    const column = element('.pick .tgc[data-date="2027-01-12"]')
    const { left, top } = column.getBoundingClientRect()
    press(column, { x: from.x - left, y: from.y - top })
    moveTo(to)
    wheel({ deltaY: 100, shiftKey: true })
    await app.settled()
    expect(columns()[0]).toBe('2027-01-12')
    release(to)
    await app.settled()

    expect(modifies()).toEqual([[{ isAllDay: false, startMs: at(12, 13), endMs: at(12, 15) }, {}]])
  })

  it('sammelt am Touchpad viele kleine Bewegungen zu einem Tag', async () => {
    await open()
    await app.click('.pick .pkh [data-view="week"]')

    for (let part = 0; part < 4; part++) wheel({ deltaY: 10, shiftKey: true })
    await app.settled()
    expect(columns()[0]).toBe('2027-01-11')

    wheel({ deltaY: 10, shiftKey: true })
    await app.settled()
    expect(columns()[0]).toBe('2027-01-12')
  })

  it('stellt mit «Weiter», «Zurück» und «Heute» wieder den Montag nach vorn', async () => {
    await open()
    await app.click('.pick .pkh [data-view="week"]')
    const wander = async () => {
      wheel({ deltaY: 100, shiftKey: true })
      await app.settled()
    }

    await wander()
    await app.click('.pick .pkh [aria-label="Weiter"]')
    expect(columns()[0]).toBe('2027-01-18')

    await wander()
    await app.click('.pick .pkh [aria-label="Zurück"]')
    expect(columns()[0]).toBe('2027-01-18')

    await wander()
    await app.click('.pick .pkh .nav-today')
    expect(columns()[0]).toBe('2027-01-11')
  })

  describe('Name des Eintrags', () => {
    const LONG = 'Unterlagen für die Jahresplanung zusammenstellen und verteilen '.repeat(6).trim()
    const before = { width: window.innerWidth, height: window.innerHeight }
    afterEach(() => page.viewport(before.width, before.height))

    const openNamed = async (title: string) => {
      app = await renderApp({ items: [{ ...meeting(), title }] })
      await dropOn('.blk[data-item="sitzung"]', '.mini .leg')
    }
    const box = (selector: string) => element(selector).getBoundingClientRect()

    it('steht in einer eigenen Zeile über «Wann?»; die Ansichtswahl bleibt neben «Wann?»', async () => {
      await page.viewport(1280, 800)
      await openNamed(LONG)

      const [title, views] = [box('.pick .pkh b'), box('.pick .pkh .seg')]
      expect(box('.pick .pkh .what').bottom).toBeLessThanOrEqual(title.top)
      expect(views.top).toBeLessThan(title.bottom)
      expect(views.bottom).toBeGreaterThan(title.top)
    })

    it('wird gekürzt, wenn er zu lang ist, und beim Zeigen ganz genannt', async () => {
      await page.viewport(600, 700)
      await openNamed(LONG)

      const name = element('.pick .pkh .what')
      expect(name.scrollWidth).toBeGreaterThan(name.clientWidth)
      expect(getComputedStyle(name).textOverflow).toBe('ellipsis')
      expect(name.title).toBe(`Termin «${LONG}» · 1 h`)
      expect(name.getBoundingClientRect().right).toBeLessThanOrEqual(box('.pick').right)
      expect(name.getBoundingClientRect().height).toBeLessThan(30)
    })

    it('steht ganz da, solange das Fenster breit genug ist; das Overlay wächst mit', async () => {
      await page.viewport(1800, 800)
      await openNamed(LONG.slice(0, 200))

      const name = element('.pick .pkh .what')
      expect(name.scrollWidth).toBeLessThanOrEqual(name.clientWidth)
      expect(box('.pick').width).toBeGreaterThan(1060)
      expect(box('.pick').right).toBeLessThanOrEqual(window.innerWidth)
    })

    it('steht auch kurz in einer eigenen Zeile, das Overlay bleibt gleich breit', async () => {
      await page.viewport(1800, 800)
      await openNamed('Kurz')

      expect(box('.pick .pkh .what').bottom).toBeLessThanOrEqual(box('.pick .pkh b').top)
      for (const view of ['day', 'week', 'month', 'months']) {
        await app.click(`.pick .pkh [data-view="${view}"]`)
        expect(box('.pick').width).toBe(1060)
      }
    })

    it('fehlt der Titel, stehen dort Art und Dauer', async () => {
      await openNamed('')

      expect(app.text('.pick .pkh .what')).toBe('Termin · 1 h')
      expect(box('.pick .pkh .what').bottom).toBeLessThanOrEqual(box('.pick .pkh b').top)
    })
  })

  it('lässt «Heute anzeigen» und die Pfeile links stehen, gleich wie lang der Titel ist', async () => {
    app = await renderApp({ items: [meeting()] })
    await dropOn('.blk[data-item="sitzung"]', '.mini .leg')
    const lefts = () =>
      ['.nav-today', '[aria-label="Zurück"]', '[aria-label="Weiter"]'].map(
        (selector) => element(`.pick .pkh ${selector}`).getBoundingClientRect().left,
      )
    const start = lefts()
    const heading = element('.pick .pkh b').getBoundingClientRect()
    expect((start[0] ?? 0) - heading.right).toBeLessThan(20)

    for (const view of ['day', 'week', 'month', 'months']) {
      await app.click(`.pick .pkh [data-view="${view}"]`)
      for (let step = 0; step < 3; step++) {
        await app.click('.pick .pkh [aria-label="Weiter"]')
        expect(lefts()).toEqual(start)
      }
    }
  })

  it('blättert mit Shift und Mausrad im Overlay; der Kalender dahinter bleibt stehen (K9.8)', async () => {
    app = await renderApp({ items: [meeting()] })
    release(press(element('.blk[data-item="sitzung"]')))
    await app.settled()
    element('.panel [data-f="start"]').click()
    await app.settled()
    const behind = app.text('.tb .ttl .long')
    expect(pressed()).toBe('Woche')
    expect(app.text('.pick .pkh .ttl')).toBe('11. – 17. Januar 2027 · KW 2')

    // Firefox meldet das Rad mit Shift als seitliche Bewegung
    const turned = wheel({ deltaX: 100, shiftKey: true })
    await app.settled()
    expect(turned.defaultPrevented).toBe(true)
    expect(app.text('.pick .pkh .ttl')).toBe('12. – 18. Januar 2027 · KW 2/3')
    expect(app.text('.tb .ttl .long')).toBe(behind)

    wheel({ deltaY: -100, shiftKey: true })
    await app.settled()
    expect(app.text('.pick .pkh .ttl')).toBe('11. – 17. Januar 2027 · KW 2')

    // Ohne Shift rollt das Raster wie gewohnt; geblättert wird nicht
    expect(wheel({ deltaY: 100 }).defaultPrevented).toBe(false)
    await app.settled()
    expect(app.text('.pick .pkh .ttl')).toBe('11. – 17. Januar 2027 · KW 2')
    expect(app.text('.tb .ttl .long')).toBe(behind)
  })

  it('führt aus dem Monat mit einem Klick auf den Tag zur Uhrzeit', async () => {
    await open()
    await app.click('.pick .pkh [data-view="month"]')

    await clickAt(centerOf(element('.pick .mc[data-date="2027-01-22"]')))

    expect(pressed()).toBe('Tag')
    expect(app.text('.pick .pkh .ttl')).toBe('Fr. 22. Januar 2027')
    expect(modifies()).toEqual([])
  })

  it('setzt in der Woche mit einem Klick auf den Wochentag nur den Tag', async () => {
    await open()
    await app.click('.pick .pkh [data-view="week"]')

    await clickAt(centerOf(element('.pick .wkh .dh[data-date="2027-01-15"]')))

    expect(modifies()).toEqual([[{ startMs: at(15, 9), endMs: at(15, 10) }, {}]])
  })

  it('schliesst mit «Abbrechen», «Schliessen», Escape und einem Klick daneben, ohne zu ändern', async () => {
    await open()
    await app.click('.pick .pkf [data-pick="cancel"]')
    expect(app.$('.pick')).toBeNull()

    await dropOn('.blk[data-item="sitzung"]', '.mini .md[data-date="2027-01-14"]')
    await app.click('.pick .pkh [aria-label="Schliessen"]')
    expect(app.$('.pick')).toBeNull()

    await dropOn('.blk[data-item="sitzung"]', '.mini .md[data-date="2027-01-14"]')
    element('.pick').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await app.settled()
    expect(app.$('.pick')).toBeNull()

    await dropOn('.blk[data-item="sitzung"]', '.mini .md[data-date="2027-01-14"]')
    element('.scrim.pks').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    await app.settled()
    expect(app.$('.pick')).toBeNull()
    expect(modifies()).toEqual([])
  })

  it('lässt Einträge im Overlay liegen: dort wird nicht gezogen', async () => {
    await open()
    await app.click('.pick .pkh [data-view="week"]')

    dragTo(element('.pick .blk[data-item="sitzung"]'), inPicker('2027-01-15', 600))

    expect(document.querySelector('.ghost')).toBeNull()
  })
})
