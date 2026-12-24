// Hilfen für die Prüfungen im echten Thunderbird: Skripte im Innern von Thunderbird und in der
// Seite des Kalender-Tabs ausführen. Die Skripte sind Text, weil TypeScript Services, Cc, Ci und
// `content` nicht kennt. Nur Test-Werkzeug, nicht Teil des Add-ins.
import fs from 'node:fs'
import path from 'node:path'
import { ADDON_ID, ARTIFACTS_DIR, type RunningThunderbird } from './thunderbird'

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

const SPACE_BUTTON = 'calendar-addin_lod911-spacesButton-linus_kalender'
const CALENDAR_PAGE = '/calendar/calendar.html'

// Hilfen, die den Skripten im Innern von Thunderbird vorangestellt werden
const PRELUDE = `
  const { cal } = ChromeUtils.importESModule('resource:///modules/calendar/calUtils.sys.mjs');
  const mainWindow = () => Services.wm.getMostRecentWindow('mail:3pane');
  const tabmail = () => mainWindow().document.getElementById('tabmail');
  const spaceButton = () => mainWindow().document.getElementById(${JSON.stringify(SPACE_BUTTON)});
  const isCalendarTab = (tab) => Boolean(tab.browser?.currentURI?.spec.endsWith(${JSON.stringify(CALENDAR_PAGE)}));
`

/** Eine Mitteilung an Eingeladene, wie Thunderbird sie verschicken wollte */
export interface SentInvitation {
  /** REQUEST (Einladung oder Änderung), CANCEL (Absage), REPLY (Antwort an den Organisator) */
  method: string
  to: string[]
  title: string
  recurrenceId: string | null
  /** Stand der Zusage der Eingeladenen in der Mitteilung */
  statuses: string[]
}

export class CalendarClient {
  constructor(private readonly thunderbird: RunningThunderbird) {}

  /** Skript im Innern von Thunderbird; `body` ist der Körper einer async-Funktion */
  chrome<T>(body: string, args: unknown[] = [], timeoutMs = 30_000): Promise<T> {
    return this.thunderbird.marionette.execute<T>(body, args, timeoutMs)
  }

  /**
   * Skript in der Seite des gerade gezeigten Tabs. `content` ist das Fenster der Seite,
   * `content.wrappedJSObject.messenger` die Schnittstelle des Add-ins.
   */
  page<T>(body: string, timeoutMs = 30_000): Promise<T> {
    // Frame-Skripte aus data:-URLs werden nicht als UTF-8 gelesen
    const ascii = body.replace(
      /[\u0080-\uffff]/g,
      (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`,
    )
    return this.chrome<T>(
      `
      const [body, timeoutMs] = arguments;
      const win = Services.wm.getMostRecentWindow('mail:3pane');
      const browser = win.document.getElementById('tabmail').currentTabInfo.browser;
      if (!browser) throw new Error('Der gezeigte Tab hat keine Seite');
      const mm = browser.messageManager;
      const topic = 'test:' + Math.random().toString(36).slice(2);
      const result = await new Promise((resolve) => {
        const timer = win.setTimeout(() => resolve({ ok: false, error: 'keine Antwort' }), timeoutMs);
        mm.addMessageListener(topic, function listener(message) {
          mm.removeMessageListener(topic, listener);
          win.clearTimeout(timer);
          resolve(message.data);
        });
        const code = 'const { setTimeout } = ChromeUtils.importESModule("resource://gre/modules/Timer.sys.mjs");'
          + '(async () => {' + body + '})().then('
          + '(value) => sendAsyncMessage(' + JSON.stringify(topic) + ', { ok: true, value: JSON.stringify(value ?? null) }),'
          + '(error) => sendAsyncMessage(' + JSON.stringify(topic) + ', { ok: false, error: String(error && error.message || error) }))';
        mm.loadFrameScript('data:,' + encodeURIComponent(code), false);
      });
      if (!result.ok) throw new Error('Fehler in der Seite: ' + result.error);
      return JSON.parse(result.value);
      `,
      [ascii, timeoutMs - 2000],
      timeoutMs,
    )
  }

  async waitFor<T>(
    what: string,
    check: () => Promise<T>,
    timeoutMs = 20_000,
  ): Promise<NonNullable<T>> {
    const deadline = Date.now() + timeoutMs
    for (;;) {
      const value = await check().catch(() => null)
      if (value) return value
      if (Date.now() > deadline) {
        throw new Error(`Zeit abgelaufen: ${what}. Log: ${this.thunderbird.logFile}`)
      }
      await sleep(200)
    }
  }

  /** Bild des Hauptfensters, zum Ansehen nach dem Lauf */
  async screenshot(name: string): Promise<string> {
    const shot = await this.thunderbird.marionette.send<{ value: string }>(
      'WebDriver:TakeScreenshot',
      { full: true },
    )
    const file = path.join(ARTIFACTS_DIR, 'bilder', name)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, Buffer.from(shot.value, 'base64'))
    return file
  }

  spaceButtonTitle(): Promise<string | null> {
    return this.waitFor('Knopf in der Bereichsleiste', () =>
      this.chrome<string | null>(
        `${PRELUDE} const button = spaceButton(); return button && (button.title || button.getAttribute('aria-label'));`,
      ),
    )
  }

  /** Klickt den Knopf in der Bereichsleiste und wartet, bis die Seite des Tabs steht */
  async openCalendarTab(): Promise<void> {
    await this.waitFor('Knopf in der Bereichsleiste', () =>
      this.chrome<boolean>(
        `${PRELUDE} const button = spaceButton(); button?.click(); return Boolean(button);`,
      ),
    )
    await this.waitFor('Kalender-Tab geladen', async () =>
      (await this.isCalendarTabShown())
        ? this.page<boolean>('return content.document.querySelector("main") !== null')
        : false,
    )
  }

  isCalendarTabShown(): Promise<boolean> {
    return this.chrome(`${PRELUDE} return isCalendarTab(tabmail().currentTabInfo);`)
  }

  calendarTabCount(): Promise<number> {
    return this.chrome(`${PRELUDE} return tabmail().tabInfo.filter(isCalendarTab).length;`)
  }

  async closeCalendarTab(): Promise<void> {
    await this.chrome(
      `${PRELUDE} for (const tab of tabmail().tabInfo.filter(isCalendarTab)) tabmail().closeTab(tab);`,
    )
  }

  /** Texte aller Elemente der Seite des Tabs, auf die der Selektor passt */
  texts(selector: string): Promise<string[]> {
    return this.page(
      `return [...content.document.querySelectorAll(${JSON.stringify(selector)})].map((e) => e.textContent)`,
    )
  }

  /** Wartet, bis in der Seite des Tabs mindestens `count` Elemente auf den Selektor passen */
  async waitForElements(selector: string, count = 1): Promise<string[]> {
    return this.waitFor(`${count} × ${selector}`, async () => {
      const found = await this.texts(selector)
      return found.length >= count ? found : null
    })
  }

  /** Klickt das erste Element der Seite des Tabs, auf das der Selektor passt */
  click(selector: string): Promise<boolean> {
    return this.page(
      `const el = content.document.querySelector(${JSON.stringify(selector)}); el?.click(); return Boolean(el)`,
    )
  }

  /** Drückt und löst die Maus auf dem Element, ohne zu ziehen: So öffnet ein Eintrag das Feld */
  press(selector: string): Promise<void> {
    return this.page(`
      const el = content.document.querySelector(${JSON.stringify(selector)});
      if (!el) throw new Error('Nicht gefunden: ' + ${JSON.stringify(selector)});
      const rect = el.getBoundingClientRect();
      for (const type of ['pointerdown', 'pointerup']) {
        el.dispatchEvent(new content.PointerEvent(type, {
          bubbles: true, cancelable: true, clientX: rect.left + 8, clientY: rect.top + 6,
          button: 0, pointerId: 1, isPrimary: true,
        }));
      }
    `)
  }

  /** Schreibt in ein Eingabefeld oder wählt in einer Auswahlliste, wie es der User täte */
  fill(selector: string, value: string): Promise<void> {
    return this.page(`
      const [selector, value] = ${JSON.stringify([selector, value])};
      const el = content.document.querySelector(selector);
      if (!el) throw new Error('Nicht gefunden: ' + selector);
      el.focus();
      el.value = value;
      const type = el.localName === 'select' ? 'change' : 'input';
      el.dispatchEvent(new content.Event(type, { bubbles: true }));
    `)
  }

  /**
   * Tippt mit echten Tastendrücken in das Element (WebDriver-Tastenwerte); `held` bleibt dabei
   * gedrückt, z. B. Control. Der Cursor bleibt, wo er ist, wenn das Element schon den Fokus hat.
   */
  async type(selector: string, keys: string[], held?: string): Promise<void> {
    await this.chrome(`
      const win = Services.wm.getMostRecentWindow('mail:3pane');
      win.focus();
      win.document.getElementById('tabmail').currentTabInfo.browser.focus();
    `)
    await this.page(`
      const selector = ${JSON.stringify(selector)};
      const el = content.document.querySelector(selector);
      if (!el) throw new Error('Nicht gefunden: ' + selector);
      el.focus();
    `)
    const presses = keys.flatMap((value) => [
      { type: 'keyDown', value },
      { type: 'keyUp', value },
    ])
    const actions = held
      ? [{ type: 'keyDown', value: held }, ...presses, { type: 'keyUp', value: held }]
      : presses
    await this.thunderbird.marionette.send('WebDriver:PerformActions', {
      actions: [{ type: 'key', id: 'tastatur', actions }],
    })
    await this.thunderbird.marionette.send('WebDriver:ReleaseActions')
    // Die Tasten laufen über einen anderen Prozess; kurz warten, bis sie verarbeitet sind
    await this.chrome('await new Promise((r) => setTimeout(r, 300));')
  }

  /** Rollt das Element ins Bild, damit ein Bildschirmfoto es zeigt */
  show(selector: string): Promise<void> {
    return this.page(
      `content.document.querySelector(${JSON.stringify(selector)})?.scrollIntoView({ block: 'end' })`,
    )
  }

  /** Das HTML im Innern des ersten Elements, auf das der Selektor passt */
  html(selector: string): Promise<string> {
    return this.page(
      `return content.document.querySelector(${JSON.stringify(selector)})?.innerHTML ?? ''`,
    )
  }

  /** Was in den Eingabefeldern steht, auf die der Selektor passt */
  values(selector: string): Promise<string[]> {
    return this.page(
      `return [...content.document.querySelectorAll(${JSON.stringify(selector)})].map((e) => e.value)`,
    )
  }

  /** Stellt Thunderbird und die Seiten auf das dunkle oder das helle Farbschema */
  setDark(isDark: boolean): Promise<void> {
    return this.chrome(
      `Services.prefs.setIntPref('ui.systemUsesDarkTheme', arguments[0] ? 1 : 0);
       Services.prefs.setIntPref('layout.css.prefers-color-scheme.content-override', arguments[0] ? 0 : 1);`,
      [isDark],
    )
  }

  /** Fährt mit der Maus auf einen Punkt im ersten Element auf `selector` und klickt dort */
  clickAt(selector: string, at: { x: number; y: number }): Promise<void> {
    return this.page(`
      const [selector, at] = ${JSON.stringify([selector, at])};
      const doc = content.document;
      const zone = doc.querySelector(selector);
      if (!zone) throw new Error('Nicht gefunden: ' + selector);
      const rect = zone.getBoundingClientRect();
      const point = { bubbles: true, cancelable: true, clientX: rect.left + at.x, clientY: rect.top + at.y };
      const target = doc.elementFromPoint(point.clientX, point.clientY);
      if (!target) throw new Error('Punkt ausserhalb des Fensters: ' + selector);
      target.dispatchEvent(new content.PointerEvent('pointermove', { ...point, pointerId: 1, isPrimary: true }));
      target.dispatchEvent(new content.MouseEvent('click', point));
    `)
  }

  /**
   * Rechtsklick auf das Element. Er läuft durch Thunderbird wie der einer echten Maus: Fängt die
   * Seite ihn nicht ab, geht Thunderbirds eigenes Menü auf.
   */
  async rightClick(selector: string): Promise<void> {
    const inPage = await this.page<{ x: number; y: number }>(`
      const selector = ${JSON.stringify(selector)};
      const el = content.document.querySelector(selector);
      if (!el) throw new Error('Nicht gefunden: ' + selector);
      const rect = el.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + Math.min(rect.height / 2, 10) };
    `)
    const frame = await this.chrome<{ x: number; y: number }>(`
      const win = Services.wm.getMostRecentWindow('mail:3pane');
      win.focus();
      const browser = win.document.getElementById('tabmail').currentTabInfo.browser;
      const rect = browser.getBoundingClientRect();
      return { x: rect.left, y: rect.top };
    `)
    await this.thunderbird.marionette.send('WebDriver:PerformActions', {
      actions: [
        {
          type: 'pointer',
          id: 'maus',
          parameters: { pointerType: 'mouse' },
          actions: [
            {
              type: 'pointerMove',
              x: Math.round(frame.x + inPage.x),
              y: Math.round(frame.y + inPage.y),
              duration: 0,
            },
            { type: 'pointerDown', button: 2 },
            { type: 'pointerUp', button: 2 },
          ],
        },
      ],
    })
    await this.thunderbird.marionette.send('WebDriver:ReleaseActions')
    await this.chrome('await new Promise((r) => setTimeout(r, 300));')
  }

  /** Die Menüs von Thunderbird selbst, die gerade offen sind */
  openNativeMenus(): Promise<string[]> {
    return this.chrome(`
      const win = Services.wm.getMostRecentWindow('mail:3pane');
      return [...win.document.querySelectorAll('menupopup')]
        .filter((popup) => popup.state !== 'closed')
        .map((popup) => popup.id);
    `)
  }

  /**
   * Zieht mit der Maus: vom ersten Element auf `from` zu einem Punkt im ersten Element auf `to`,
   * `at` Pixel von dessen linker oberer Ecke. Ohne `release` bleibt die Maus gedrückt.
   */
  drag(from: string, to: string, at: { x: number; y: number }, release = true): Promise<void> {
    return this.page(`
      const [from, to, at, release] = ${JSON.stringify([from, to, at, release])};
      const doc = content.document;
      const source = doc.querySelector(from);
      const zone = doc.querySelector(to);
      if (!source || !zone) throw new Error('Nicht gefunden: ' + (source ? to : from));
      const fire = (type, point, target) => target.dispatchEvent(new content.PointerEvent(type, {
        bubbles: true, cancelable: true, clientX: point.x, clientY: point.y,
        button: 0, pointerId: 1, isPrimary: true,
      }));
      const [a, b] = [source.getBoundingClientRect(), zone.getBoundingClientRect()];
      const start = { x: a.left + 8, y: a.top + 6 };
      const end = { x: b.left + at.x, y: b.top + at.y };
      fire('pointerdown', start, source);
      fire('pointermove', { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 }, doc.body);
      fire('pointermove', end, doc.body);
      if (release) fire('pointerup', end, doc.body);
    `)
  }

  /**
   * Ruft `messenger.calendarData.<call>` in der Seite des Kalender-Tabs auf, z. B.
   * `api('getItems(0, 1)')`. Der Tab muss offen sein.
   */
  async api<T>(call: string, timeoutMs = 30_000): Promise<T> {
    const json = await this.page<string>(
      `const page = content.wrappedJSObject;
       return page.JSON.stringify((await page.messenger.calendarData.${call}) ?? null);`,
      timeoutMs,
    )
    return JSON.parse(json) as T
  }

  /** Sammelt ab jetzt die Meldungen des Ereignisses, abzuholen mit `events()` */
  async watch(event: 'onChange' | 'onCalendarChange'): Promise<void> {
    await this.page(`
      const page = content.wrappedJSObject;
      page.testEvents ??= new page.Object();
      page.testEvents.${event} = new page.Array();
      const listener = (change) => page.testEvents.${event}.push(page.JSON.stringify(change));
      page.messenger.calendarData.${event}.addListener(Cu.exportFunction(listener, content));
    `)
  }

  async events<T>(event: 'onChange' | 'onCalendarChange'): Promise<T[]> {
    const json = await this.page<string[]>(
      `return [...content.wrappedJSObject.testEvents.${event}];`,
    )
    return json.map((entry) => JSON.parse(entry) as T)
  }

  /** Legt einen lokalen Kalender an und liefert seine Kennung */
  createCalendar(name: string, color = '#8250df'): Promise<string> {
    return this.chrome(
      `${PRELUDE}
      const [name, color] = arguments;
      const calendar = cal.manager.createCalendar('storage', Services.io.newURI('moz-storage-calendar://'));
      calendar.name = name;
      cal.manager.registerCalendar(calendar);
      calendar.setProperty('color', color);
      // Die Identität des Testkontos, damit Einladungen erkannt werden
      calendar.setProperty('imip.identity.key', 'id1');
      return calendar.id;`,
      [name, color],
    )
  }

  /** Setzt eine Eigenschaft des Kalenders, wie es Thunderbirds eigene Oberfläche täte */
  setCalendarProperty(calendarId: string, name: string, value: unknown): Promise<void> {
    return this.chrome(
      `${PRELUDE}
      const [calendarId, name, value] = arguments;
      cal.manager.getCalendarById(calendarId).setProperty(name, value);`,
      [calendarId, name, value],
    )
  }

  calendarProperty<T>(calendarId: string, name: string): Promise<T> {
    return this.chrome(
      `${PRELUDE}
      const [calendarId, name] = arguments;
      return cal.manager.getCalendarById(calendarId).getProperty(name);`,
      [calendarId, name],
    )
  }

  /** Legt die Einträge eines iCalendar-Texts im Kalender an, wie es der alte Kalender täte */
  addIcs(calendarId: string, ics: string, timeoutMs = 120_000): Promise<number> {
    return this.chrome(
      `${PRELUDE}
      const [calendarId, ics] = arguments;
      const calendar = cal.manager.getCalendarById(calendarId);
      const parser = Cc['@mozilla.org/calendar/ics-parser;1'].createInstance(Ci.calIIcsParser);
      parser.parseString(ics);
      const items = parser.getItems();
      for (const item of items) await calendar.addItem(item);
      return items.length;`,
      [calendarId, ics],
      timeoutMs,
    )
  }

  /**
   * Liest einen Kalender mehrmals direkt in Thunderbird, ohne das Add-in: Zeit und Anzahl der
   * Einträge samt Vorkommen von Serien. Für die Tempo-Messung.
   */
  readCalendar(
    calendarId: string,
    startMs: number,
    endMs: number,
    runs: number,
  ): Promise<{ ms: number; items: number }[]> {
    return this.chrome(
      `${PRELUDE}
      const [calendarId, startMs, endMs, runs] = arguments;
      const calendar = cal.manager.getCalendarById(calendarId);
      const filter = Ci.calICalendar.ITEM_FILTER_ALL_ITEMS | Ci.calICalendar.ITEM_FILTER_CLASS_OCCURRENCES;
      const toDateTime = (ms) => cal.dtz.jsDateToDateTime(new Date(ms), cal.dtz.defaultTimezone);
      const readings = [];
      for (let run = 0; run < runs; run++) {
        const begin = ChromeUtils.now();
        let items = 0;
        for await (const chunk of cal.iterate.streamValues(calendar.getItems(filter, 0, toDateTime(startMs), toDateTime(endMs)))) {
          items += chunk.length;
        }
        readings.push({ ms: ChromeUtils.now() - begin, items });
      }
      return readings;`,
      [calendarId, startMs, endMs, runs],
      120_000,
    )
  }

  /** Liefert den Eintrag als iCalendar-Text, so wie Thunderbird ihn gespeichert hat */
  storedIcs(calendarId: string, itemId: string): Promise<string | null> {
    return this.chrome(
      `${PRELUDE}
      const [calendarId, itemId] = arguments;
      const item = await cal.manager.getCalendarById(calendarId).getItem(itemId);
      return item ? item.icalString : null;`,
      [calendarId, itemId],
    )
  }

  /**
   * Fängt die Mitteilungen an Eingeladene ab, bevor Thunderbird sie als Mail verschickt.
   * Abzuholen mit `sentInvitations()`.
   */
  catchInvitations(): Promise<void> {
    return this.chrome(
      `${PRELUDE}
      cal.itip.sentForTest = [];
      cal.itip.getImipTransport = () => ({
        sendItems(recipients, itipItem) {
          const [item] = itipItem.getItemList();
          cal.itip.sentForTest.push({
            method: itipItem.responseMethod,
            to: recipients.map((recipient) => recipient.id.toLowerCase()).sort(),
            title: item.title,
            recurrenceId: item.recurrenceId ? item.recurrenceId.icalString : null,
            statuses: item.getAttendees().map((attendee) => attendee.participationStatus),
          });
          return true;
        },
      });`,
    )
  }

  /** Die seit dem letzten Abholen abgefangenen Mitteilungen */
  sentInvitations(): Promise<SentInvitation[]> {
    return this.chrome(`${PRELUDE} return cal.itip.sentForTest.splice(0);`)
  }

  setCalendarReadOnly(calendarId: string, isReadOnly: boolean): Promise<void> {
    return this.chrome(
      `${PRELUDE} cal.manager.getCalendarById(arguments[0]).readOnly = arguments[1];`,
      [calendarId, isReadOnly],
    )
  }

  /** Ist das Add-in geladen und eingeschaltet? */
  addon(): Promise<{ version: string; isActive: boolean; isTemporary: boolean } | null> {
    return this.chrome(
      `
      const { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs');
      const addon = await AddonManager.getAddonByID(arguments[0]);
      return addon && { version: addon.version, isActive: addon.isActive, isTemporary: addon.temporarilyInstalled };
      `,
      [ADDON_ID],
    )
  }
}
