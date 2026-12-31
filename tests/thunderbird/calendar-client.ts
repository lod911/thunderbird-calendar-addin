// Hilfen für die Prüfungen im echten Thunderbird: Skripte im Innern von Thunderbird und in der
// Seite des Kalender-Tabs ausführen. Die Skripte sind Text, weil TypeScript Services, Cc, Ci und
// `content` nicht kennt. Nur Test-Werkzeug, nicht Teil des Add-ins.
import fs from 'node:fs'
import path from 'node:path'
import { mailSource, type TestMail } from '../support/mail-source'
import { ADDON_ID, ARTIFACTS_DIR, type RunningThunderbird } from './thunderbird'

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

const SPACE_BUTTON = 'calendar-addin_lod911-spacesButton-linus_kalender'
const CALENDAR_PAGE = '/calendar/calendar.html'
const TASKS_BUTTON = 'calendar-addin_lod911-spacesButton-linus_aufgaben'
const TASKS_PAGE = '/calendar/tasks.html'

// Hilfen, die den Skripten im Innern von Thunderbird vorangestellt werden
const PRELUDE = `
  const { cal } = ChromeUtils.importESModule('resource:///modules/calendar/calUtils.sys.mjs');
  const mainWindow = () => Services.wm.getMostRecentWindow('mail:3pane');
  const tabmail = () => mainWindow().document.getElementById('tabmail');
  const spaceButton = () => mainWindow().document.getElementById(${JSON.stringify(SPACE_BUTTON)});
  const isCalendarTab = (tab) => Boolean(tab.browser?.currentURI?.spec.endsWith(${JSON.stringify(CALENDAR_PAGE)}));
  const isTasksTab = (tab) => Boolean(tab.browser?.currentURI?.spec.endsWith(${JSON.stringify(TASKS_PAGE)}));
  const popupWindow = (query) => [...Services.wm.getEnumerator('mail:extensionPopup')].find((win) =>
    win.document.querySelector('browser')?.currentURI?.spec.includes(${JSON.stringify(CALENDAR_PAGE)} + query));
  const mailWindow = () => popupWindow('?mail=');
  const reminderWindow = () => popupWindow('?reminders=');
  const pause = (ms) => new Promise((resolve) => mainWindow().setTimeout(resolve, ms));
`

const MAIL_BUTTON = 'calendar-addin_lod911-messageDisplayAction-toolbarbutton'
const MAIL_FOLDER = 'Post'

/** Eine Mitteilung an Eingeladene, wie Thunderbird sie verschicken wollte */
export interface SentInvitation {
  /** REQUEST (Einladung oder Änderung), CANCEL (Absage), REPLY (Antwort an den Organisator) */
  method: string
  to: string[]
  title: string
  /** Kennung des Termins, an der der Organisator die Antwort zuordnet */
  uid: string
  recurrenceId: string | null
  /** Stand der Zusage der Eingeladenen in der Mitteilung */
  statuses: string[]
}

export type { TestMail }

/** Wo eine Mail gezeigt wird: im gezeigten Tab oder in ihrem eigenen Fenster */
export type MailPlace = 'tab' | 'window'

export class CalendarClient {
  /** `popup:<Teil der Adresse>`: das Fenster eines anderen Add-ins, z. B. der Editor von Linus-Mail */
  private target: 'tab' | 'mailWindow' | 'reminderWindow' | `popup:${string}` = 'tab'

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
      ${PRELUDE}
      const [body, timeoutMs, target] = arguments;
      const win = mainWindow();
      const foreign = (part) => [...Services.wm.getEnumerator('mail:extensionPopup')].find((popup) =>
        popup.document.querySelector('browser')?.currentURI?.spec.includes(part));
      const browser = target === 'tab'
        ? tabmail().currentTabInfo.browser
        : (target.startsWith('popup:') ? foreign(target.slice(6))
          : target === 'mailWindow' ? mailWindow() : reminderWindow())?.document.querySelector('browser');
      if (!browser) throw new Error('Keine Seite: ' + target);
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
      [ascii, timeoutMs - 2000, this.target],
      timeoutMs,
    )
  }

  /**
   * Alles, was sonst die Seite des gezeigten Tabs meint (`texts`, `click`, `fill` …), meint in
   * `run` das kleine Fenster bei der Mail.
   */
  inMailWindow<T>(run: () => Promise<T>): Promise<T> {
    return this.inWindow('mailWindow', run)
  }

  /** Wie `inMailWindow`, für das Fenster der Erinnerungen */
  inReminderWindow<T>(run: () => Promise<T>): Promise<T> {
    return this.inWindow('reminderWindow', run)
  }

  /** Wie `inMailWindow`, für das Fenster eines anderen Add-ins, dessen Adresse `urlPart` enthält */
  inPopup<T>(urlPart: string, run: () => Promise<T>): Promise<T> {
    return this.inWindow(`popup:${urlPart}`, run)
  }

  /** Adressen der offenen Fenster von Add-ins */
  popupUrls(): Promise<string[]> {
    return this.chrome(
      `return [...Services.wm.getEnumerator('mail:extensionPopup')].map((win) =>
        win.document.querySelector('browser')?.currentURI?.spec ?? '');`,
    )
  }

  /** Schliesst die Fenster von Add-ins, deren Adresse `urlPart` enthält */
  closePopups(urlPart: string): Promise<void> {
    return this.chrome(
      `for (const win of [...Services.wm.getEnumerator('mail:extensionPopup')]) {
        if (win.document.querySelector('browser')?.currentURI?.spec.includes(arguments[0])) win.close();
      }`,
      [urlPart],
    )
  }

  private async inWindow<T>(
    target: 'mailWindow' | 'reminderWindow' | `popup:${string}`,
    run: () => Promise<T>,
  ): Promise<T> {
    this.target = target
    try {
      return await run()
    } finally {
      this.target = 'tab'
    }
  }

  isReminderWindowOpen(): Promise<boolean> {
    return this.chrome(`${PRELUDE} return Boolean(reminderWindow());`)
  }

  /** Wie viele Fenster des Add-ins mit den Erinnerungen offen sind */
  reminderWindowCount(): Promise<number> {
    return this.chrome(
      `${PRELUDE} return [...Services.wm.getEnumerator('mail:extensionPopup')].filter((win) =>
        win.document.querySelector('browser')?.currentURI?.spec.includes('?reminders=')).length;`,
    )
  }

  /** Thunderbirds eigenes Fenster der Erinnerungen */
  isNativeAlarmWindowOpen(): Promise<boolean> {
    return this.chrome(`return Boolean(Services.wm.getMostRecentWindow('Calendar:AlarmWindow'));`)
  }

  screenshotReminderWindow(name: string): Promise<string> {
    return this.screenshotPopup('?reminders=', name)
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
  async openCalendarTab({ keepNote = false } = {}): Promise<void> {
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
    if (!keepNote) await this.readTakeoverNote()
  }

  /**
   * Öffnet den Kalender-Tab mit der Woche von Montag bis Sonntag statt der fliessenden, damit eine
   * Prüfung mit Einträgen der laufenden Woche an jedem Wochentag dasselbe sieht.
   */
  async openCalendarWeek(): Promise<void> {
    await this.openCalendarTab()
    await this.page(`
      const { storage } = content.wrappedJSObject.messenger;
      const { settings } = await storage.local.get('settings');
      const week = { weekShows: 'monday', dayColumnsShows: 'monday' };
      await storage.local.set({ settings: { ...(settings ?? {}), ...week } });
    `)
    await this.closeCalendarTab()
    await this.openCalendarTab()
  }

  /**
   * Liest den einmaligen Hinweis «Linus-Kalender ersetzt jetzt Thunderbirds Kalender» wie der
   * User mit «Verstanden» weg, sobald feststeht, ob die Übernahme gilt.
   */
  async readTakeoverNote(): Promise<void> {
    await this.page(`
      const page = content.wrappedJSObject;
      for (let round = 0; round < 100; round += 1) {
        const button = content.document.querySelector('[data-note="takeover-first"] [data-act="noticed"]');
        if (button) {
          button.click();
          return;
        }
        const { settings } = await page.messenger.storage.local.get('settings');
        const { takeoverState } = await page.messenger.storage.session.get('takeoverState');
        // Schon gelesen, oder es gibt nichts zu lesen
        if (settings?.takeoverNoticed || (takeoverState && !takeoverState.isTakenOver)) return;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    `)
  }

  /** Das SVG, das Thunderbird in der Lasche des Kalender-Tabs zeigt; Thunderbird legt es als data:-Adresse ab */
  calendarTabIcon(): Promise<string | null> {
    return this.waitFor('Symbol in der Lasche', () =>
      this.chrome<string | null>(
        `${PRELUDE} const tab = tabmail().tabInfo.find(isCalendarTab);
        const src = tab?.tabNode.querySelector('.tab-icon-image')?.src ?? '';
        const start = 'data:image/svg+xml;base64,';
        return src.startsWith(start) ? mainWindow().atob(src.slice(start.length)) : null;`,
      ),
    )
  }

  isCalendarTabShown(): Promise<boolean> {
    return this.chrome(`${PRELUDE} return isCalendarTab(tabmail().currentTabInfo);`)
  }

  calendarTabCount(): Promise<number> {
    return this.chrome(`${PRELUDE} return tabmail().tabInfo.filter(isCalendarTab).length;`)
  }

  /** Ob der gezeigte Tab Thunderbirds Zeile mit der Adresse der Seite zeigt */
  isAddressBarShown(): Promise<boolean> {
    return this.chrome(
      `${PRELUDE}
       const box = tabmail().currentTabInfo.root?.querySelector('.contentTabToolbox');
       return Boolean(box) && mainWindow().getComputedStyle(box).display !== 'none';`,
    )
  }

  /** Öffnet einen Inhalts-Tab mit einer fremden Seite, oder lädt sie in den gezeigten Tab */
  async showForeignPage(where: 'newTab' | 'thisTab'): Promise<void> {
    await this.chrome(
      `${PRELUDE}
       const url = 'data:text/html,<title>Fremd</title><p>Fremde Seite</p>';
       if (arguments[0] === 'newTab') tabmail().openTab('contentTab', { url });
       else {
         const { MailE10SUtils } = ChromeUtils.importESModule('resource:///modules/MailE10SUtils.sys.mjs');
         MailE10SUtils.loadURI(tabmail().currentTabInfo.browser, url);
       }`,
      [where],
    )
    await this.waitFor('fremde Seite', () =>
      this.chrome<boolean>(
        `${PRELUDE} return tabmail().currentTabInfo.browser?.currentURI?.spec.startsWith('data:') === true;`,
      ),
    )
  }

  async closeCalendarTab(): Promise<void> {
    await this.chrome(
      `${PRELUDE} for (const tab of tabmail().tabInfo.filter(isCalendarTab)) tabmail().closeTab(tab);`,
    )
  }

  /**
   * Die Knöpfe der Bereichsleiste von «Mail» an abwärts und die Zeilen ihres Aufklappmenüs, in
   * ihrer Reihenfolge; die eigenen gekürzt auf den Namen des Bereichs.
   */
  spaceOrder(which: 'first' | 'second' = 'first'): Promise<{ buttons: string[]; menu: string[] }> {
    return this.chrome(
      `${this.mainWindowScript(which)}
       const doc = win.document;
       const short = (id) => id.replace(/^calendar-addin_lod911-spacesButton-/, '').replace(/-menuitem$/, '');
       const shown = (selector) => [...doc.querySelectorAll(selector)].map((element) => short(element.id));
       return {
         buttons: shown('#spacesToolbar .spaces-toolbar-button:not(#spacesToolbarAddonsOverflowButton)'),
         menu: shown('#spacesButtonMenuPopup > menuitem'),
       };`,
    )
  }

  /**
   * Die Trennstriche, die Linus-Kalender in die Bereichsleiste gesetzt hat: wonach und wovor jeder
   * steht (die eigenen Knöpfe gekürzt auf den Namen des Bereichs) und wie gross er gezeichnet ist.
   */
  spaceSeparators(which: 'first' | 'second' = 'first'): Promise<
    {
      after: string | null
      before: string | null
      role: string | null
      width: number
      height: number
    }[]
  > {
    return this.chrome(
      `${this.mainWindowScript(which)}
       const short = (element) => element ? element.id.replace(/^calendar-addin_lod911-spacesButton-/, '') : null;
       return [...win.document.querySelectorAll('[id^="calendar-addin_lod911-spacesSeparator"]')].map((line) => {
         const rect = line.getBoundingClientRect();
         return {
           after: short(line.previousElementSibling),
           before: short(line.nextElementSibling),
           role: line.getAttribute('role'),
           width: rect.width,
           height: rect.height,
         };
       });`,
    )
  }

  /** Klickt «Linus-Aufgaben» in der Bereichsleiste und wartet, bis die Seite des Tabs steht */
  async openTasksTab(): Promise<void> {
    await this.waitFor('Knopf «Linus-Aufgaben» in der Bereichsleiste', () =>
      this.chrome<boolean>(
        `${PRELUDE} const button = mainWindow().document.getElementById(${JSON.stringify(TASKS_BUTTON)});
         button?.click(); return Boolean(button);`,
      ),
    )
    await this.waitFor('Tab der Aufgaben geladen', async () =>
      (await this.isTasksTabShown())
        ? this.page<boolean>(
            'return content.document.querySelector("main[data-area=tasks]") !== null',
          )
        : false,
    )
  }

  isTasksTabShown(): Promise<boolean> {
    return this.chrome(`${PRELUDE} return isTasksTab(tabmail().currentTabInfo);`)
  }

  /** Titel und Symbol in der Lasche des Tabs der Aufgaben; das Symbol als SVG-Text */
  tasksTabLabel(): Promise<{ title: string; icon: string | null }> {
    return this.waitFor('Lasche des Tabs der Aufgaben', () =>
      this.chrome<{ title: string; icon: string | null } | null>(
        `${PRELUDE} const tab = tabmail().tabInfo.find(isTasksTab);
        const src = tab?.tabNode.querySelector('.tab-icon-image')?.src ?? '';
        const start = 'data:image/svg+xml;base64,';
        return src.startsWith(start)
          ? { title: tab.title, icon: mainWindow().atob(src.slice(start.length)) }
          : null;`,
      ),
    )
  }

  async closeTasksTab(): Promise<void> {
    await this.chrome(
      `${PRELUDE} for (const tab of tabmail().tabInfo.filter(isTasksTab)) tabmail().closeTab(tab);`,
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

  /**
   * Drückt die Maus an einem Punkt im Element (`at` Pixel von seiner linken oberen Ecke) und
   * lässt sie dort wieder los, oder zieht vorher nach `to`.
   */
  pressAt(
    selector: string,
    at: { x: number; y: number },
    to: { x: number; y: number } = at,
  ): Promise<void> {
    return this.page(`
      const [selector, at, to] = ${JSON.stringify([selector, at, to])};
      const doc = content.document;
      const el = doc.querySelector(selector);
      if (!el) throw new Error('Nicht gefunden: ' + selector);
      const rect = el.getBoundingClientRect();
      const fire = (type, offset) => {
        const point = { x: rect.left + offset.x, y: rect.top + offset.y };
        (doc.elementFromPoint(point.x, point.y) ?? el).dispatchEvent(new content.PointerEvent(type, {
          bubbles: true, cancelable: true, clientX: point.x, clientY: point.y,
          button: 0, pointerId: 1, isPrimary: true,
        }));
      };
      fire('pointermove', at);
      fire('pointerdown', at);
      if (to.x !== at.x || to.y !== at.y) {
        fire('pointermove', { x: (at.x + to.x) / 2, y: (at.y + to.y) / 2 });
        fire('pointermove', to);
      }
      fire('pointerup', to);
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
  async setDark(isDark: boolean): Promise<void> {
    await this.chrome(
      `Services.prefs.setIntPref('ui.systemUsesDarkTheme', arguments[0] ? 1 : 0);
       Services.prefs.setIntPref('layout.css.prefers-color-scheme.content-override', arguments[0] ? 0 : 1);`,
      [isDark],
    )
    // Knöpfe blenden ihre Fläche in 0.15 s um; ein Bild davor zeigte den Übergang
    await new Promise((resolve) => setTimeout(resolve, 300))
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

  /**
   * Zieht mit der echten Maus: vom ersten Element auf `from` zu einem Punkt im ersten Element auf
   * `to`, `at` Pixel von dessen linker oberer Ecke. So kommt nach dem Loslassen auch der Klick,
   * den der Browser selbst schickt. Ohne `release` bleibt die Maus gedrückt, bis `releaseMouse`.
   */
  async mouseDrag(
    from: string,
    to: string,
    at: { x: number; y: number },
    release = true,
  ): Promise<void> {
    const inPage = await this.page<{ x: number; y: number }[]>(`
      const [from, to, at] = ${JSON.stringify([from, to, at])};
      const source = content.document.querySelector(from);
      const zone = content.document.querySelector(to);
      if (!source || !zone) throw new Error('Nicht gefunden: ' + (source ? to : from));
      const [a, b] = [source.getBoundingClientRect(), zone.getBoundingClientRect()];
      return [{ x: a.left + 8, y: a.top + 6 }, { x: b.left + at.x, y: b.top + at.y }];
    `)
    const frame = await this.chrome<{ x: number; y: number }>(`
      const win = Services.wm.getMostRecentWindow('mail:3pane');
      win.focus();
      const browser = win.document.getElementById('tabmail').currentTabInfo.browser;
      const rect = browser.getBoundingClientRect();
      return { x: rect.left, y: rect.top };
    `)
    const [start, end] = inPage.map((point) => ({
      x: Math.round(frame.x + point.x),
      y: Math.round(frame.y + point.y),
    })) as [{ x: number; y: number }, { x: number; y: number }]
    const move = (point: { x: number; y: number }) => ({
      type: 'pointerMove',
      x: point.x,
      y: point.y,
      duration: 50,
    })
    await this.thunderbird.marionette.send('WebDriver:PerformActions', {
      actions: [
        {
          type: 'pointer',
          id: 'maus',
          parameters: { pointerType: 'mouse' },
          actions: [
            { ...move(start), duration: 0 },
            { type: 'pointerDown', button: 0 },
            move({ x: Math.round((start.x + end.x) / 2), y: Math.round((start.y + end.y) / 2) }),
            move(end),
            ...(release ? [{ type: 'pointerUp', button: 0 }] : []),
          ],
        },
      ],
    })
    if (release) await this.releaseMouse()
  }

  /** Dreht das echte Mausrad mit gedrückter Strg-Taste über der Mitte des Elements */
  ctrlWheel(selector: string, deltaY: number): Promise<void> {
    return this.wheel(selector, deltaY, 'ctrl')
  }

  /** Dreht das echte Mausrad über der Mitte des Elements, auf Wunsch mit gedrückter Taste */
  async wheel(selector: string, deltaY: number, held?: 'ctrl' | 'shift'): Promise<void> {
    const inPage = await this.page<{ x: number; y: number }>(`
      const el = content.document.querySelector(${JSON.stringify(selector)});
      if (!el) throw new Error('Nicht gefunden: ' + ${JSON.stringify(selector)});
      const rect = el.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + Math.min(rect.height / 2, 60) };
    `)
    const frame = await this.chrome<{ x: number; y: number }>(`
      const win = Services.wm.getMostRecentWindow('mail:3pane');
      win.focus();
      const rect = win.document.getElementById('tabmail').currentTabInfo.browser.getBoundingClientRect();
      return { x: rect.left, y: rect.top };
    `)
    const at = { x: Math.round(frame.x + inPage.x), y: Math.round(frame.y + inPage.y) }
    const key = held && { ctrl: '\uE009', shift: '\uE008' }[held]
    await this.thunderbird.marionette.send('WebDriver:PerformActions', {
      actions: [
        ...(key
          ? [
              {
                type: 'key',
                id: 'tasten',
                actions: [
                  { type: 'keyDown', value: key },
                  { type: 'pause', duration: 0 },
                  { type: 'keyUp', value: key },
                ],
              },
            ]
          : []),
        {
          type: 'wheel',
          id: 'rad',
          actions: [
            { type: 'pause', duration: 0 },
            { type: 'scroll', ...at, deltaX: 0, deltaY, duration: 0, origin: 'viewport' },
            { type: 'pause', duration: 0 },
          ],
        },
      ],
    })
    await this.releaseMouse()
  }

  /** Der Zoom der Seite im gezeigten Tab; 1 heisst unverändert */
  zoom(): Promise<number> {
    return this.chrome(`
      const { browser } = Services.wm.getMostRecentWindow('mail:3pane')
        .document.getElementById('tabmail').currentTabInfo;
      return browser.fullZoom * browser.textZoom;
    `)
  }

  /** Was in der Zwischenablage liegt (die des Tests, ohne Bildschirm), je Art; leer, wenn sie fehlt */
  clipboard(): Promise<{ html: string; text: string }> {
    return this.chrome(`
      const read = (flavor) => {
        const transferable = Cc['@mozilla.org/widget/transferable;1'].createInstance(Ci.nsITransferable);
        transferable.init(null);
        transferable.addDataFlavor(flavor);
        try {
          Services.clipboard.getData(transferable, Ci.nsIClipboard.kGlobalClipboard);
          const data = {};
          transferable.getTransferData(flavor, data);
          return data.value.QueryInterface(Ci.nsISupportsString).data;
        } catch {
          return '';
        }
      };
      return { html: read('text/html'), text: read('text/plain') };
    `)
  }

  /** Lässt die Maus los, die `mouseDrag` gedrückt hält */
  async releaseMouse(): Promise<void> {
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

  /**
   * Stört das Ändern von Einträgen in diesem Kalender, wie es ein Server täte: Jede Änderung
   * dauert `delayMs` und scheitert danach mit `error`, wenn einer angegeben ist. `null` stellt
   * Thunderbirds eigenes Verhalten wieder her.
   */
  tamperWrites(
    calendarId: string,
    how: { delayMs?: number; error?: string } | null,
  ): Promise<void> {
    return this.chrome(
      `${PRELUDE}
      const [calendarId, how] = arguments;
      const found = cal.manager.getCalendarById(calendarId);
      const calendar = found.wrappedJSObject ?? found;
      delete calendar.modifyItem;
      if (!how) return;
      const original = calendar.modifyItem;
      calendar.modifyItem = async function (...args) {
        if (how.delayMs) await pause(how.delayMs);
        if (how.error) throw new Error(how.error);
        return original.apply(this, args);
      };`,
      [calendarId, how],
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
            uid: item.id,
            recurrenceId: item.recurrenceId ? item.recurrenceId.icalString : null,
            statuses: item.getAttendees().map((attendee) => attendee.participationStatus),
          });
          return true;
        },
      });`,
    )
  }

  /** Wie `catchInvitations`, aber der Versand scheitert: Thunderbird nimmt die Mail nicht an */
  refuseInvitations(): Promise<void> {
    return this.chrome(
      `${PRELUDE}
      cal.itip.sentForTest = [];
      cal.itip.getImipTransport = () => ({ sendItems: () => false });`,
    )
  }

  /** Die seit dem letzten Abholen abgefangenen Mitteilungen */
  sentInvitations(): Promise<SentInvitation[]> {
    return this.chrome(`${PRELUDE} return cal.itip.sentForTest.splice(0);`)
  }

  /** Legt eine erfundene Karte ins persönliche Adressbuch des Wegwerf-Profils */
  addContact(vCard: string): Promise<void> {
    return this.chrome(
      `const { MailServices } = ChromeUtils.importESModule('resource:///modules/MailServices.sys.mjs');
      const { VCardUtils } = ChromeUtils.importESModule('resource:///modules/VCardUtils.sys.mjs');
      const book = MailServices.ab.getDirectory('jsaddrbook://abook.sqlite');
      book.addCard(VCardUtils.vCardToAbCard(arguments[0]));`,
      [vCard],
    )
  }

  setCalendarReadOnly(calendarId: string, isReadOnly: boolean): Promise<void> {
    return this.chrome(
      `${PRELUDE} cal.manager.getCalendarById(arguments[0]).readOnly = arguments[1];`,
      [calendarId, isReadOnly],
    )
  }

  /** Legt die Mail in den Ordner «Post» der lokalen Ordner; nichts wird gesendet oder empfangen */
  addMail(mail: TestMail): Promise<void> {
    const text = mailSource(mail)
    return this.chrome(
      `
      const [name, text] = arguments;
      const { MailServices } = ChromeUtils.importESModule('resource:///modules/MailServices.sys.mjs');
      const root = MailServices.accounts.localFoldersServer.rootFolder;
      if (!root.containsChildNamed(name)) root.createSubfolder(name, null);
      const folder = root.getChildNamed(name).QueryInterface(Ci.nsIMsgLocalMailFolder);
      // Der Ordner speichert Bytes: Umlaute als UTF-8
      folder.addMessage(String.fromCharCode(...new TextEncoder().encode(text)));
      `,
      [MAIL_FOLDER, text],
    )
  }

  /** Thunderbirds Nummer der Mail in dieser Sitzung, gesucht über ihre Kennung (Message-ID) */
  messageNumber(headerMessageId: string): Promise<number> {
    return this.waitFor(`Mail ${headerMessageId}`, () =>
      this.page<number | null>(
        `const found = await content.wrappedJSObject.messenger.messages.query(
           content.wrappedJSObject.JSON.parse(${JSON.stringify(JSON.stringify({ headerMessageId }))}));
         return found.messages[0]?.id ?? null;`,
      ),
    )
  }

  /** Zeigt im Mail-Tab die Mail mit diesem Betreff aus dem Ordner «Post» */
  async showMail(subject: string): Promise<void> {
    await this.chrome(
      `${PRELUDE}
      const [name, subject] = arguments;
      const { MailServices } = ChromeUtils.importESModule('resource:///modules/MailServices.sys.mjs');
      const folder = MailServices.accounts.localFoldersServer.rootFolder.getChildNamed(name);
      tabmail().switchToTab(0);
      const about3Pane = tabmail().currentAbout3Pane;
      about3Pane.displayFolder(folder.URI);
      for (let round = 0; round < 50; round += 1) {
        const view = about3Pane.gDBView;
        const count = view?.rowCount ?? 0;
        for (let row = 0; row < count; row += 1) {
          if (view.getMsgHdrAt(row).mime2DecodedSubject === subject) {
            about3Pane.threadTree.selectedIndex = row;
            return;
          }
        }
        await pause(200);
      }
      throw new Error('Mail nicht gefunden: ' + subject);`,
      [MAIL_FOLDER, subject],
    )
    await this.waitFor('Mail gezeigt', () =>
      this.chrome<boolean>(
        `${PRELUDE}
        const about = tabmail().currentAbout3Pane.messageBrowser.contentWindow;
        return about.gMessage?.mime2DecodedSubject === arguments[0]
          && Boolean(about.document.getElementById(${JSON.stringify(MAIL_BUTTON)}));`,
        [subject],
      ),
    )
  }

  /** Wo die Mail mit dieser Kennung liegt (Ordnername, `null`: nirgends) und ob sie als Spam gilt */
  mailState(headerMessageId: string): Promise<{ folder: string | null; isJunk: boolean }> {
    return this.chrome(
      `const { MailServices } = ChromeUtils.importESModule('resource:///modules/MailServices.sys.mjs');
      for (const folder of MailServices.accounts.localFoldersServer.rootFolder.descendants) {
        const header = folder.msgDatabase.getMsgHdrForMessageID(arguments[0]);
        if (header) {
          return { folder: folder.name, isJunk: header.getStringProperty('junkscore') === '100' };
        }
      }
      return { folder: null, isJunk: false };`,
      [headerMessageId],
    )
  }

  /** Löscht die gezeigte Mail endgültig, ohne Papierkorb */
  deleteShownMail(): Promise<void> {
    return this.chrome(
      `${PRELUDE}
      const about = tabmail().currentAbout3Pane.messageBrowser.contentWindow;
      const header = about.gMessage;
      header.folder.deleteMessages([header], null, true, false, null, false);
      await pause(500);`,
    )
  }

  /**
   * Verschiebt die Mail mit diesem Betreff in den lokalen Ordner `target`; er entsteht bei Bedarf.
   * Gesucht wird in allen lokalen Ordnern.
   */
  moveMail(subject: string, target: string): Promise<void> {
    return this.chrome(
      `${PRELUDE}
      const [subject, target] = arguments;
      const { MailServices } = ChromeUtils.importESModule('resource:///modules/MailServices.sys.mjs');
      const root = MailServices.accounts.localFoldersServer.rootFolder;
      if (!root.containsChildNamed(target)) root.createSubfolder(target, null);
      const destination = root.getChildNamed(target);
      let found = null;
      for (const folder of root.descendants) {
        if (folder === destination) continue;
        for (const header of folder.messages) {
          if (header.mime2DecodedSubject === subject) found = { folder, header };
        }
      }
      if (!found) throw new Error('Mail nicht gefunden: ' + subject);
      await new Promise((resolve, reject) => {
        MailServices.copy.copyMessages(found.folder, [found.header], destination, true, {
          onStartCopy() {}, onProgress() {}, setMessageKey() {}, getMessageId() { return null; },
          onStopCopy(status) { status === 0 ? resolve() : reject(new Error('Verschieben: ' + status)); },
        }, null, false);
      });
      await pause(300);`,
      [subject, target],
    )
  }

  /** Was der Tab mit den Ordnern gewählt hat; `null`: Ein anderer Tab ist vorn, oder nichts ist gewählt */
  selectedMail(): Promise<{ folder: string; subject: string; shown: string | null } | null> {
    return this.chrome(
      `${PRELUDE}
      if (tabmail().currentTabInfo.mode.name !== 'mail3PaneTab') return null;
      const about3Pane = tabmail().currentAbout3Pane;
      const header = about3Pane.gDBView?.hdrForFirstSelectedMessage;
      if (!header) return null;
      const shown = about3Pane.messageBrowser.contentWindow.gMessage;
      return {
        folder: about3Pane.gFolder.name,
        subject: header.mime2DecodedSubject,
        shown: shown?.mime2DecodedSubject ?? null,
      };`,
    )
  }

  /** Beschriftung des Knopfs bei der Mail und die Zeilen seines Menüs */
  mailAction(): Promise<{ label: string; items: string[] }> {
    return this.chrome(
      `${PRELUDE}
      const about = tabmail().currentAbout3Pane.messageBrowser.contentWindow;
      const button = about.document.getElementById(${JSON.stringify(MAIL_BUTTON)});
      const popup = button.querySelector('menupopup');
      const shown = new Promise((resolve) => popup.addEventListener('popupshown', resolve, { once: true }));
      popup.openPopup(button, 'after_start');
      await shown;
      const items = [...popup.querySelectorAll('menuitem')].map((item) => item.label);
      const hidden = new Promise((resolve) => popup.addEventListener('popuphidden', resolve, { once: true }));
      popup.hidePopup();
      await hidden;
      return { label: button.label, items };`,
    )
  }

  /** Wie der Knopf bei der Mail gezeichnet ist: Beschriftung, Hinweis und der Platz für den Pfeil */
  mailActionLayout(): Promise<{
    label: string
    tooltip: string
    /** Platz vom letzten Buchstaben bis zum Rand des Knopfs, in Pixeln; dort steht der Pfeil des Menüs */
    roomPx: number
  }> {
    return this.chrome(
      `${PRELUDE}
      const about = tabmail().currentAbout3Pane.messageBrowser.contentWindow;
      const button = about.document.getElementById(${JSON.stringify(MAIL_BUTTON)});
      const text = button.querySelector('.toolbarbutton-text');
      // Die Breite der Beschriftung ohne den Leerraum am Ende
      const probe = about.document.createElement('span');
      probe.textContent = button.label.trimEnd();
      probe.style.cssText = 'position:absolute;visibility:hidden;white-space:pre;font:' +
        about.getComputedStyle(text).font;
      about.document.body.append(probe);
      const inkPx = probe.getBoundingClientRect().width;
      probe.remove();
      const box = text.getBoundingClientRect();
      const start = box.left + Number.parseFloat(about.getComputedStyle(text).paddingInlineStart);
      return {
        label: button.label,
        tooltip: button.getAttribute('tooltiptext') ?? '',
        roomPx: Math.round(button.getBoundingClientRect().right - (start + inkPx)),
      };`,
    )
  }

  /** Öffnet das Menü des Knopfs bei der Mail und wählt die Zeile; wartet auf das Fenster */
  async chooseMailAction(label: string): Promise<void> {
    await this.chrome(
      `${PRELUDE}
      const about = tabmail().currentAbout3Pane.messageBrowser.contentWindow;
      const button = about.document.getElementById(${JSON.stringify(MAIL_BUTTON)});
      const popup = button.querySelector('menupopup');
      const shown = new Promise((resolve) => popup.addEventListener('popupshown', resolve, { once: true }));
      popup.openPopup(button, 'after_start');
      await shown;
      const item = [...popup.querySelectorAll('menuitem')].find((entry) => entry.label === arguments[0]);
      if (!item) throw new Error('Zeile fehlt: ' + arguments[0]);
      mainWindow().linusTestBeganAt = Date.now();
      popup.activateItem(item);`,
      [label],
    )
    await this.waitFor('Fenster bei der Mail', () => this.isMailWindowOpen())
    await this.inMailWindow(() =>
      this.waitFor('Fenster bei der Mail geladen', () =>
        this.page<boolean>('return content.document.querySelector("main") !== null'),
      ),
    )
  }

  /** Ctrl+Shift+P mit echten Tastendrücken, im Fenster, das Marionette gerade bedient */
  private async pressShortcutKeys(): Promise<void> {
    const control = '\uE009'
    const shift = '\uE008'
    await this.thunderbird.marionette.send('WebDriver:PerformActions', {
      actions: [
        {
          type: 'key',
          id: 'tastatur',
          actions: [
            { type: 'keyDown', value: control },
            { type: 'keyDown', value: shift },
            { type: 'keyDown', value: 'p' },
            { type: 'keyUp', value: 'p' },
            { type: 'keyUp', value: shift },
            { type: 'keyUp', value: control },
          ],
        },
      ],
    })
    await this.thunderbird.marionette.send('WebDriver:ReleaseActions')
  }

  /**
   * Drückt Ctrl+Shift+P im Hauptfenster (V166).
   * @param focus `page`: Der Fokus liegt in der Seite des gezeigten Tabs; `window`: in
   *   Thunderbirds eigener Oberfläche, die Seite sieht die Taste nicht
   */
  async pressCommandsShortcut(focus: 'page' | 'window' = 'window'): Promise<void> {
    await this.chrome(
      `${PRELUDE}
      const win = mainWindow();
      win.focus();
      if (arguments[0] === 'page') tabmail().currentTabInfo.browser.focus();
      else Services.focus.clearFocus(win);`,
      [focus],
    )
    await this.chrome(`${PRELUDE} mainWindow().linusTestBeganAt = Date.now();`)
    await this.pressShortcutKeys()
    await this.chrome('await new Promise((r) => setTimeout(r, 300));')
  }

  /**
   * Für die Tempo-Messung: Millisekunden vom letzten Auslösen (Zeile im Menü bei der Mail,
   * Schnellaktion, Kürzel) bis zum sichtbaren Inhalt der Seite, die `page` gerade meint.
   * @param beganAt Anderer Beginn, als Zeitpunkt von Thunderbirds Uhr
   */
  async shownAfterAction(beganAt?: number): Promise<number> {
    const began =
      beganAt ?? (await this.chrome<number>(`${PRELUDE} return mainWindow().linusTestBeganAt;`))
    const shownAt = await this.waitFor('Inhalt sichtbar', () =>
      this.page<number>(
        `const mark = content.performance.getEntriesByName('linus-kalender-sichtbar')[0];
         return mark ? content.performance.timeOrigin + mark.startTime : 0;`,
      ),
    )
    return shownAt - began
  }

  /**
   * Für die Tempo-Messung: zeigt die Mail und misst vom Ende des Ladens der Mail, bis die
   * Einladungskarte fertig steht (V145).
   */
  timeCard(subject: string): Promise<number> {
    return this.chrome(
      `${PRELUDE}
      const [name, subject] = arguments;
      const { MailServices } = ChromeUtils.importESModule('resource:///modules/MailServices.sys.mjs');
      const folder = MailServices.accounts.localFoldersServer.rootFolder.getChildNamed(name);
      tabmail().switchToTab(0);
      const about3Pane = tabmail().currentAbout3Pane;
      about3Pane.displayFolder(folder.URI);
      const about = about3Pane.messageBrowser.contentWindow;
      const view = about3Pane.gDBView;
      let row = -1;
      for (let index = 0; index < (view?.rowCount ?? 0); index += 1) {
        if (view.getMsgHdrAt(index).mime2DecodedSubject === subject) row = index;
      }
      if (row < 0) throw new Error('Mail nicht gefunden: ' + subject);
      const loaded = new Promise((resolve) =>
        about.addEventListener('MsgLoaded', () => resolve(about.performance.now()), { once: true }));
      about3Pane.threadTree.selectedIndex = row;
      const began = await loaded;
      const frame = () => new Promise((resolve) => about.requestAnimationFrame(resolve));
      for (let tries = 0; tries < 600; tries += 1) {
        const host = about.getMessagePaneBrowser()?.contentDocument?.getElementById('linus-kalender-karte');
        const inner = host?.openOrClosedShadowRoot?.querySelector('.inv');
        if (inner?.getAttribute('aria-busy') === 'false') return about.performance.now() - began;
        await frame();
      }
      throw new Error('Karte nicht erschienen');`,
      [MAIL_FOLDER, subject],
      60_000,
    )
  }

  /**
   * Öffnet ein leeres Fenster zum Verfassen, drückt darin Ctrl+Shift+P und schliesst es wieder.
   * @returns Wie oft Thunderbirds Rechtschreibprüfung dabei ausgelöst wurde; geöffnet wird sie nicht
   */
  async pressShortcutInCompose(): Promise<number> {
    const { marionette } = this.thunderbird
    const before = (await marionette.send('WebDriver:GetWindowHandle')) as { value: string }
    await this.chrome(
      `const { MailServices } = ChromeUtils.importESModule('resource:///modules/MailServices.sys.mjs');
      const params = Cc['@mozilla.org/messengercompose/composeparams;1'].createInstance(Ci.nsIMsgComposeParams);
      params.composeFields = Cc['@mozilla.org/messengercompose/composefields;1'].createInstance(Ci.nsIMsgCompFields);
      MailServices.compose.OpenComposeWindowWithParams(null, params);`,
    )
    await this.waitFor('Fenster zum Verfassen', async () =>
      this.chrome<boolean>(
        `const win = Services.wm.getMostRecentWindow('msgcompose');
        return Boolean(win?.document.getElementById('messageEditor')?.contentDocument?.body);`,
      ),
    )
    const handles = (await marionette.send('WebDriver:GetWindowHandles')) as unknown as string[]
    let count = -1
    try {
      for (const handle of handles) {
        await marionette.send('WebDriver:SwitchToWindow', { handle, focus: true })
        const isCompose = await this.chrome<boolean>(
          `return window.document.documentElement.getAttribute('windowtype') === 'msgcompose';`,
        )
        if (!isCompose) continue
        await this.chrome(
          `window.focus();
          window.document.getElementById('messageEditor').focus();
          window.spellingForTest = 0;
          window.goDoCommand = (name) => { if (name === 'cmd_spelling') window.spellingForTest += 1; };`,
        )
        await this.pressShortcutKeys()
        await this.chrome('await new Promise((r) => setTimeout(r, 800));')
        count = await this.chrome<number>('return window.spellingForTest;')
      }
    } finally {
      await marionette.send('WebDriver:SwitchToWindow', { handle: before.value, focus: true })
      await this.closeComposeWindows()
    }
    if (count < 0) throw new Error('Kein Fenster zum Verfassen gefunden')
    return count
  }

  /** Wählt in der Nachrichtenliste alle Mails mit einem dieser Betreffe */
  selectMails(subjects: string[]): Promise<void> {
    return this.chrome(
      `${PRELUDE}
      const about3Pane = tabmail().currentAbout3Pane;
      const view = about3Pane.gDBView;
      const rows = [];
      for (let row = 0; row < view.rowCount; row += 1) {
        if (arguments[0].includes(view.getMsgHdrAt(row).mime2DecodedSubject)) rows.push(row);
      }
      about3Pane.threadTree.selectedIndices = rows;
      await pause(300);`,
      [subjects],
    )
  }

  /**
   * Öffnet das Rechtsklick-Menü auf der gewählten Zeile der Nachrichtenliste (`list`) oder auf
   * dem Text der gezeigten Mail (`page`) und liest das Untermenü «Linus-Kalender» mit den
   * Schnellaktionen. `title` ist dessen erste Zeile, `label` sein Name, `top` nennt, was im Menü
   * zuoberst steht.
   * @param title Wartet, bis die erste Zeile so lautet; ohne: bis das Hintergrundskript geantwortet hat
   * @param choose Wählt diese Zeile, statt das Menü zu schliessen
   * @returns `null`: Das Menü zeigt keine Schnellaktionen
   */
  quickMenu(
    place: 'list' | 'page',
    { title = null, choose = null }: { title?: string | null; choose?: string | null } = {},
  ): Promise<{
    title: string
    label: string
    top: string[]
    rows: string[]
    disabled: string[]
  } | null> {
    return this.chrome(
      `${PRELUDE}
      const [place, wanted, choose] = arguments;
      const about3Pane = tabmail().currentAbout3Pane;
      const aboutMessage = about3Pane.messageBrowser.contentWindow;
      let target = null;
      let view = about3Pane;
      if (place === 'list') {
        const tree = about3Pane.threadTree;
        target = tree.getRowAtIndex(tree.selectedIndex);
      } else {
        const browser = aboutMessage.getMessagePaneBrowser();
        view = browser.contentWindow;
        target = browser.contentDocument.body;
      }
      if (!target) throw new Error('Kein Ziel für den Rechtsklick');
      const box = target.getBoundingClientRect();
      const documents = [about3Pane.document, aboutMessage.document, mainWindow().document];
      const openPopup = () => documents
        .flatMap((doc) => [...doc.querySelectorAll('menupopup')])
        .find((popup) => popup.state === 'open' && !popup.closest('menu'));
      target.dispatchEvent(new view.MouseEvent('contextmenu', {
        bubbles: true, cancelable: true, composed: true, button: 2, buttons: 2,
        clientX: box.left + 30, clientY: box.top + 8, view,
      }));
      let popup = null;
      for (let round = 0; round < 50 && !popup; round += 1) {
        await pause(100);
        popup = openPopup();
      }
      if (!popup) throw new Error('Rechtsklick-Menü nicht geöffnet');
      const entry = () => popup.querySelector('[id$="-menuitem-_quick-' + place + '"]');
      // Die erste Zeile nennt die Mail (K8.7); sie zählt nicht zu den Zeilen
      const about = () => popup.querySelector('[id$="-menuitem-_quick-' + place + '-about"]');
      // Das Hintergrundskript beschriftet das Menü, nachdem es aufgeklappt ist
      for (let round = 0; round < 40; round += 1) {
        await pause(100);
        const menu = entry();
        if (wanted === null ? round >= 15 : menu && !menu.hidden && about()?.label === wanted) break;
      }
      const menu = entry();
      // Was im Menü zuoberst steht: nach Thunderbirds Zeile mit den Symbolen bis zur Trennlinie
      const top = [];
      let node = popup.querySelector(':scope > #mailContext-sep-navigation')?.nextElementSibling
        ?? popup.firstElementChild;
      for (; node; node = node.nextElementSibling) {
        if (node.hidden) continue;
        if (node.localName === 'menuseparator') break;
        top.push(node.label);
      }
      const close = async () => {
        const hidden = new Promise((resolve) => popup.addEventListener('popuphidden', resolve, { once: true }));
        popup.hidePopup();
        await hidden;
      };
      if (!menu || menu.hidden) {
        await close();
        return null;
      }
      const inner = menu.menupopup;
      const shown = [...inner.children].filter((item) => !item.hidden && item !== about());
      const result = {
        title: about()?.label ?? '',
        label: menu.label,
        top,
        rows: shown.map((item) => item.localName === 'menuseparator' ? '—' : item.label),
        disabled: shown.filter((item) => item.disabled).map((item) => item.label),
      };
      if (choose === null) {
        await close();
        return result;
      }
      const item = shown.find((row) => row.label === choose);
      if (!item) {
        await close();
        throw new Error('Zeile fehlt: ' + choose + ' in ' + result.rows.join(' | '));
      }
      const opened = new Promise((resolve) => inner.addEventListener('popupshown', resolve, { once: true }));
      menu.openMenu(true);
      await opened;
      mainWindow().linusTestBeganAt = Date.now();
      inner.activateItem(item);
      return result;`,
      [place, title, choose],
    )
  }

  /** Innere Höhe des Fensters bei der Mail */
  mailWindowHeight(): Promise<number> {
    return this.chrome(`${PRELUDE} return mailWindow().innerHeight;`)
  }

  isMailWindowOpen(): Promise<boolean> {
    return this.chrome(`${PRELUDE} return Boolean(mailWindow());`)
  }

  /** Innere Breite des Fensters bei der Mail */
  mailWindowWidth(): Promise<number> {
    return this.chrome(`${PRELUDE} return mailWindow().innerWidth;`)
  }

  /** Bild des Fensters bei der Mail, zum Ansehen nach dem Lauf */
  screenshotMailWindow(name: string): Promise<string> {
    return this.screenshotPopup('?mail=', name)
  }

  /** Bild des Fensters eines Add-ins, dessen Adresse `query` enthält */
  async screenshotPopup(query: string, name: string): Promise<string> {
    const { marionette } = this.thunderbird
    const before = await marionette.send<{ value: string }>('WebDriver:GetWindowHandle')
    const handles = await marionette.send<string[]>('WebDriver:GetWindowHandles')
    try {
      for (const handle of handles) {
        await marionette.send('WebDriver:SwitchToWindow', { handle, focus: false })
        const isWanted = await this.chrome<boolean>(
          `return document.documentElement.getAttribute('windowtype') === 'mail:extensionPopup'
            && Boolean(document.querySelector('browser')?.currentURI?.spec.includes(arguments[0]));`,
          [query],
        )
        if (!isWanted) continue
        const shot = await marionette.send<{ value: string }>('WebDriver:TakeScreenshot', {
          full: true,
        })
        const file = path.join(ARTIFACTS_DIR, 'bilder', name)
        fs.mkdirSync(path.dirname(file), { recursive: true })
        fs.writeFileSync(file, Buffer.from(shot.value, 'base64'))
        return file
      }
      throw new Error(`Fenster des Add-ins nicht gefunden: ${query}`)
    } finally {
      await marionette.send('WebDriver:SwitchToWindow', { handle: before.value, focus: false })
    }
  }

  /** Offene Fenster zum Verfassen: Betreff und Empfänger; gesendet wird in den Tests nie */
  composeWindows(): Promise<{ subject: string; to: string }[]> {
    return this.chrome(
      `return [...Services.wm.getEnumerator('msgcompose')].map((win) => ({
        subject: win.document.getElementById('msgSubject')?.value ?? '',
        to: [...win.document.querySelectorAll('#toAddrContainer mail-address-pill')]
          .map((pill) => pill.fullAddress ?? pill.label ?? '').join(', '),
      }));`,
    )
  }

  /** Der Text jedes offenen Fensters zum Verfassen, als HTML */
  composeBodies(): Promise<string[]> {
    return this.chrome(
      `return [...Services.wm.getEnumerator('msgcompose')].map((win) =>
        win.document.getElementById('messageEditor')?.contentDocument?.body?.innerHTML ?? '');`,
    )
  }

  /** Die Anhänge des zuletzt geöffneten Fensters zum Verfassen, mit Inhalt */
  composeAttachments(): Promise<{ name: string; contentType: string; bytes: number[] }[]> {
    return this.chrome(
      `const win = Services.wm.getMostRecentWindow('msgcompose');
      const found = [];
      for (const row of win?.gAttachmentBucket?.itemChildren ?? []) {
        const { name, contentType, url } = row.attachment;
        const file = Services.io.newURI(url).QueryInterface(Ci.nsIFileURL).file;
        found.push({ name, contentType, bytes: [...(await IOUtils.read(file.path))] });
      }
      return found;`,
    )
  }

  /** Das Fenster zum Verfassen schreibt reinen Text, kein HTML */
  isComposePlainText(): Promise<boolean> {
    return this.chrome(`return !Services.wm.getMostRecentWindow('msgcompose').IsHTMLEditor();`)
  }

  /**
   * Tut, als hätte Thunderbird die Mail im zuletzt geöffneten Fenster zum Verfassen abgeschickt:
   * dieselben Ereignisse in derselben Reihenfolge, die `compose.onAfterSend` auslösen. Gesendet
   * wird nichts.
   * @param mode `later`: «Später senden»
   */
  simulateSent(mode: 'now' | 'later' = 'now'): Promise<void> {
    return this.chrome(
      `const win = Services.wm.getMostRecentWindow('msgcompose');
      if (!win) throw new Error('Kein Fenster zum Verfassen');
      const msgType = Ci.nsIMsgCompDeliverMode[arguments[0] === 'later' ? 'Later' : 'Now'];
      win.dispatchEvent(
        new win.CustomEvent('compose-prepare-message-start', { detail: { msgType } }));
      win.dispatchEvent(new win.CustomEvent('compose-prepare-message-completed'));
      Services.obs.notifyObservers({ composeWindow: win }, 'mail:composeSendProgressStop');`,
      [mode],
    )
  }

  /** Ersetzt im zuletzt geöffneten Fenster zum Verfassen die Empfänger im Feld «An» */
  setComposeTo(to: string): Promise<void> {
    return this.chrome(
      `const win = Services.wm.getMostRecentWindow('msgcompose');
      win.SetComposeDetails({ identityKey: null, to: arguments[0] });`,
      [to],
    )
  }

  /** Legt im Speicher des Add-ins einen Wunsch an den Kalender-Tab ab, wie es der Hintergrund tut */
  storeRequest(key: string, request: object): Promise<void> {
    return this.page(
      `const page = content.wrappedJSObject;
       const values = page.JSON.parse(${JSON.stringify(JSON.stringify({ [key]: request }))});
       await page.messenger.storage.local.set(values);`,
    )
  }

  /**
   * Richtet ein erfundenes Standardkonto mit Identität ein; verbunden wird es nie.
   * Ohne Identität öffnet Thunderbird kein Fenster für eine Weiterleitung im Text.
   */
  addMailAccount(): Promise<void> {
    return this.chrome(
      `
      const { MailServices } = ChromeUtils.importESModule('resource:///modules/MailServices.sys.mjs');
      const identity = MailServices.accounts.createIdentity();
      identity.email = 'test@example.com';
      identity.fullName = 'Test Person';
      const server = MailServices.accounts.createIncomingServer('test', 'pop.example.com', 'pop3');
      server.loginAtStartUp = false;
      server.doBiff = false;
      const account = MailServices.accounts.createAccount();
      account.incomingServer = server;
      account.addIdentity(identity);
      MailServices.accounts.defaultAccount = account;`,
    )
  }

  /** Schliesst alle Fenster zum Verfassen, ohne zu senden und ohne Entwurf */
  closeComposeWindows(): Promise<void> {
    return this.chrome(
      `for (const win of [...Services.wm.getEnumerator('msgcompose')]) {
        win.ComposeCanClose = () => true;
        win.gContentChanged = false;
        win.close();
      }`,
    )
  }

  // ── Die Einladungskarte in der gezeigten Mail (K5.1) ──────────────────────────────────────

  /**
   * Skript bei der Karte der gezeigten Mail: `card` ist `{ host, root }` oder `null`, `root` der
   * abgeschirmte Inhalt. `where`: im gezeigten Tab (Mail-Tab oder Tab einer Mail) oder im
   * eigenen Fenster der Mail.
   */
  private inCard<T>(body: string, where: MailPlace, args: unknown[] = []): Promise<T> {
    return this.chrome<T>(
      `${PRELUDE}
      const [where, ...rest] = arguments;
      const about = where === 'window'
        ? Services.wm.getMostRecentWindow('mail:messageWindow')?.messageBrowser?.contentWindow
        : tabmail().currentAboutMessage;
      const doc = about?.getMessagePaneBrowser?.()?.contentDocument;
      const host = doc?.getElementById('linus-kalender-karte') ?? null;
      const card = host && { host, root: host.openOrClosedShadowRoot };
      ${body}`,
      [where, ...args],
    )
  }

  hasCard(where: MailPlace = 'tab'): Promise<boolean> {
    return this.inCard('return Boolean(card);', where)
  }

  /** Wartet, bis die Karte steht und nichts mehr unterwegs ist */
  async waitForCard(where: MailPlace = 'tab'): Promise<void> {
    await this.waitFor('Einladungskarte', () =>
      this.inCard<boolean>(
        `return card?.root.querySelector('.inv')?.getAttribute('aria-busy') === 'false';`,
        where,
      ),
    )
  }

  /** Texte der Elemente in der Karte; ohne Karte eine leere Liste */
  cardTexts(selector: string, where: MailPlace = 'tab'): Promise<string[]> {
    return this.inCard(
      `return [...(card?.root.querySelectorAll(rest[0]) ?? [])].map((el) => el.textContent);`,
      where,
      [selector],
    )
  }

  /** Drückt den Knopf der Karte und wartet, bis sie wieder ruhig steht (oder weg ist) */
  async cardPress(act: string, where: MailPlace = 'tab'): Promise<void> {
    await this.inCard(
      `const button = card?.root.querySelector('button[data-act="' + rest[0] + '"]');
       if (!button) throw new Error('Knopf der Karte fehlt: ' + rest[0]);
       button.click();`,
      where,
      [act],
    )
    await this.waitFor('Karte fertig', () =>
      this.inCard<boolean>(
        `return !card || card.root.querySelector('.inv')?.getAttribute('aria-busy') === 'false';`,
        where,
      ),
    )
  }

  /** Wählt in der Karte den Kalender mit diesem Namen */
  cardChoose(calendarName: string, where: MailPlace = 'tab'): Promise<void> {
    return this.inCard(
      `const select = card.root.querySelector('select');
       const option = [...select.options].find((entry) => entry.textContent === rest[0]);
       if (!option) throw new Error('Kalender fehlt in der Karte: ' + rest[0]);
       select.value = option.value;
       const view = card.host.ownerDocument.defaultView;
       select.dispatchEvent(new view.Event('change', { bubbles: true }));`,
      where,
      [calendarName],
    )
  }

  /** Masse der Karte: Zeit vom Laden der Mail bis zur Karte, Farben, Lage in der Mail */
  cardFacts(where: MailPlace = 'tab'): Promise<{
    ms: number
    background: string
    color: string
    isFirst: boolean
    frame: string
  } | null> {
    return this.inCard(
      `if (!card) return null;
       const view = card.host.ownerDocument.defaultView;
       const box = view.getComputedStyle(card.root.querySelector('.inv'));
       const frame = card.root.querySelector('.strip .sn');
       return {
         ms: Number(card.host.dataset.ms ?? -1),
         background: box.backgroundColor,
         color: box.color,
         isFirst: card.host.ownerDocument.body.firstElementChild === card.host,
         frame: frame ? view.getComputedStyle(frame).borderTopColor : '',
       };`,
      where,
    )
  }

  /** Öffnet die Mail in einem eigenen Tab oder Fenster und wartet auf ihre Anzeige */
  async openMailIn(headerMessageId: string, location: 'tab' | 'window'): Promise<void> {
    await this.page(
      `await content.wrappedJSObject.messenger.messageDisplay.open(
         content.wrappedJSObject.JSON.parse(${JSON.stringify(
           JSON.stringify({ headerMessageId, location, active: true }),
         )}));`,
    )
  }

  /** Schliesst die Tabs und Fenster, die eine einzelne Mail zeigen */
  closeMailViews(): Promise<void> {
    return this.chrome(
      `${PRELUDE}
      for (const tab of tabmail().tabInfo.filter((tab) => tab.mode.name === 'mailMessageTab')) {
        tabmail().closeTab(tab);
      }
      for (const win of Services.wm.getEnumerator('mail:messageWindow')) win.close();`,
    )
  }

  /** Legt das Hintergrundskript schlafen, wie es Thunderbird nach einer Weile selbst tut */
  async terminateBackground(): Promise<void> {
    await this.chrome(
      `const { extension } = WebExtensionPolicy.getByID(arguments[0]);
       await extension.terminateBackground({ ignoreDevToolsAttached: true });`,
      [ADDON_ID],
    )
  }

  /** Läuft das Hintergrundskript gerade? */
  isBackgroundRunning(): Promise<boolean> {
    return this.chrome(
      `const { extension } = WebExtensionPolicy.getByID(arguments[0]);
       return extension.backgroundState === 'running';`,
      [ADDON_ID],
    )
  }

  /** Wie viele Tabs zeigen eine einzelne Mail? */
  messageTabCount(): Promise<number> {
    return this.chrome(
      `${PRELUDE} return tabmail().tabInfo.filter((tab) => tab.mode.name === 'mailMessageTab').length;`,
    )
  }

  /** Ruft `messenger.oldCalendar.<call>` in der Seite des Kalender-Tabs auf */
  async old<T>(call: string, timeoutMs = 30_000): Promise<T> {
    const json = await this.page<string>(
      `const page = content.wrappedJSObject;
       return page.JSON.stringify((await page.messenger.oldCalendar.${call}) ?? null);`,
      timeoutMs,
    )
    return JSON.parse(json) as T
  }

  /**
   * Schaltet die Einstellung «Alles Alte wieder einblenden» (aus heisst: übernehmen) und wartet,
   * bis der Hintergrund Thunderbirds Kalender übernommen oder zurückgegeben hat. Der
   * Kalender-Tab muss gezeigt sein.
   */
  async setTakeover(isOn: boolean): Promise<void> {
    await this.page(`
      const { storage } = content.wrappedJSObject.messenger;
      const { settings } = await storage.local.get('settings');
      await storage.local.set({ settings: { ...(settings ?? {}), showOld: ${!isOn} } });
    `)
    await this.waitFor(
      isOn ? 'übernommen' : 'zurückgegeben',
      async () => (await this.old<boolean>('isTakenOver()')) === isOn,
    )
  }

  /** Schreibt die offenen Laschen sofort in die Sitzung; Thunderbird täte es erst später */
  async saveSession(): Promise<string> {
    return this.chrome<string>(
      `const { SessionStoreManager } =
         ChromeUtils.importESModule('resource:///modules/SessionStoreManager.sys.mjs');
       SessionStoreManager._saveState();
       await SessionStoreManager.store._save();
       return await IOUtils.readUTF8(PathUtils.join(PathUtils.profileDir, 'session.json'));`,
    )
  }

  /** Sammelt ab jetzt, was den alten Kalender öffnen wollte; die Liste beginnt leer */
  async watchOldRequests(): Promise<void> {
    await this.page(`
      const page = content.wrappedJSObject;
      const isListening = Boolean(page.oldRequests);
      page.oldRequests = new page.Array();
      if (isListening) return;
      const listener = (request) => page.oldRequests.push(page.JSON.stringify(request));
      page.messenger.oldCalendar.onRequest.addListener(Cu.exportFunction(listener, content));
    `)
  }

  async oldRequests(): Promise<Record<string, unknown>[]> {
    const json = await this.page<string[]>(`return [...content.wrappedJSObject.oldRequests];`)
    return json.map((entry) => JSON.parse(entry) as Record<string, unknown>)
  }

  /** Je Hauptfenster: Ist das Element da und nicht ausgeblendet? */
  shownInMainWindows(selectors: string[]): Promise<boolean[][]> {
    return this.chrome(
      `return [...Services.wm.getEnumerator('mail:3pane')].map((win) => arguments[0].map((selector) => {
        const element = win.document.querySelector(selector);
        return Boolean(element) && win.getComputedStyle(element).display !== 'none';
      }));`,
      [selectors],
    )
  }

  /** Wert der Einstellungen von Thunderbird und ob er im Profil steht */
  boolPrefs(names: string[]): Promise<{ value: boolean; isSetByUser: boolean }[]> {
    return this.chrome(
      `return arguments[0].map((name) => ({
        value: Services.prefs.getBoolPref(name),
        isSetByUser: Services.prefs.prefHasUserValue(name),
      }));`,
      [names],
    )
  }

  /** Schreibt die Einstellungen ins Profil und liefert die Datei, wie Thunderbird sie beim Start liest */
  savedPrefsFile(): Promise<string> {
    return this.chrome(
      `Services.prefs.savePrefFile(null);
       const file = Services.dirsvc.get('ProfD', Ci.nsIFile);
       file.append('prefs.js');
       return await IOUtils.readUTF8(file.path);`,
    )
  }

  private mainWindowScript(which: 'first' | 'second'): string {
    return `const wins = [...Services.wm.getEnumerator('mail:3pane')];
      const win = wins[${which === 'first' ? 0 : 1}];
      if (!win) throw new Error('Hauptfenster fehlt');
      const tabmail = win.document.getElementById('tabmail');`
  }

  /** Öffnet Thunderbirds eigenen Kalender- oder Aufgaben-Tab, wie es dessen Knöpfe und Menüs tun */
  openOldTab(mode: 'calendar' | 'tasks', which: 'first' | 'second' = 'first'): Promise<void> {
    return this.chrome(`${this.mainWindowScript(which)} tabmail.openTab(arguments[0], {});`, [mode])
  }

  /** Die offenen Tabs von Thunderbirds eigenem Kalender, nach ihrer Art */
  oldTabs(which: 'first' | 'second' = 'first'): Promise<string[]> {
    return this.chrome(
      `${this.mainWindowScript(which)}
       const old = ['calendar', 'tasks', 'calendarEvent', 'calendarTask'];
       return tabmail.tabInfo.map((tab) => tab.mode.name).filter((name) => old.includes(name));`,
    )
  }

  /** Wie viele Kalender-Tabs von Linus-Kalender dieses Hauptfenster hat */
  calendarTabsIn(which: 'first' | 'second'): Promise<number> {
    return this.chrome(
      `${this.mainWindowScript(which)}
       return tabmail.tabInfo.filter((tab) =>
         Boolean(tab.browser?.currentURI?.spec.endsWith(${JSON.stringify(CALENDAR_PAGE)}))).length;`,
    )
  }

  closeOldTabs(): Promise<void> {
    return this.chrome(
      `${this.mainWindowScript('first')}
       const old = ['calendar', 'tasks', 'calendarEvent', 'calendarTask'];
       for (const tab of tabmail.tabInfo.filter((tab) => old.includes(tab.mode.name))) tabmail.closeTab(tab);`,
    )
  }

  /** Wie viele von Thunderbirds eigenen Fenstern für einen Termin oder eine Aufgabe offen sind */
  oldItemWindows(): Promise<number> {
    return this.chrome(
      `return [...Services.wm.getEnumerator(null)].filter((win) =>
        /calendar-event-dialog|calendar-summary-dialog/.test(win.location?.href ?? '')).length;`,
    )
  }

  /** «Umwandeln in → Termin / Aufgabe» für die Mail mit dieser Kennung, wie das Kontextmenü */
  convertMail(headerMessageId: string, isEvent: boolean): Promise<void> {
    return this.chrome(
      `${PRELUDE}
       const [name, id, isEvent] = arguments;
       const { MailServices } = ChromeUtils.importESModule('resource:///modules/MailServices.sys.mjs');
       const folder = MailServices.accounts.localFoldersServer.rootFolder.getChildNamed(name);
       const header = folder.msgDatabase.getMsgHdrForMessageID(id);
       if (!header) throw new Error('Mail nicht gefunden: ' + id);
       mainWindow().calendarExtract.extractFromEmail(header, isEvent);`,
      [MAIL_FOLDER, headerMessageId, isEvent],
    )
  }

  /** Öffnet ein zweites Hauptfenster und wartet, bis es fertig geladen ist */
  async openSecondMainWindow(): Promise<void> {
    await this.chrome(
      `const first = Services.wm.getMostRecentWindow('mail:3pane');
       first.openDialog('chrome://messenger/content/messenger.xhtml', '_blank', 'chrome,all,dialog=no');`,
    )
    await this.waitFor('zweites Hauptfenster', () =>
      this.chrome<boolean>(
        `const wins = [...Services.wm.getEnumerator('mail:3pane')];
         return wins.length === 2 && wins.every((win) => win.document.readyState === 'complete'
           && Boolean(win.document.getElementById('tabmail')?.tabModes?.calendar)
           && Boolean(win.document.getElementById('calendarButton')));`,
      ),
    )
    // Die Fenster-Zuhörer der Add-ins laufen nach dem Laden
    await sleep(500)
  }

  async closeSecondMainWindow(): Promise<void> {
    await this.chrome(
      `const wins = [...Services.wm.getEnumerator('mail:3pane')];
       if (wins.length > 1) wins[1].close();`,
    )
    await this.waitFor('zweites Fenster zu', () =>
      this.chrome<boolean>(`return [...Services.wm.getEnumerator('mail:3pane')].length === 1;`),
    )
  }

  /** Schaltet das Add-in ab oder ein, wie der User in der Add-on-Verwaltung */
  setAddonEnabled(isEnabled: boolean): Promise<void> {
    return this.chrome(
      `const { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs');
       const addon = await AddonManager.getAddonByID(arguments[0]);
       await (arguments[1] ? addon.enable() : addon.disable());`,
      [ADDON_ID, isEnabled],
    )
  }

  /** Thunderbirds eigene Fenster zum Einrichten eines Kalenders, die gerade offen sind */
  setupWindows(): Promise<{ kind: 'new' | 'properties'; calendar: string | null }[]> {
    return this.chrome(
      `return [...Services.wm.getEnumerator(null)].flatMap((win) => {
         const href = win.location?.href ?? '';
         if (href.includes('calendar-creation')) return [{ kind: 'new', calendar: null }];
         if (href.includes('calendar-properties-dialog')) {
           return [{ kind: 'properties', calendar: win.arguments?.[0]?.calendar?.name ?? null }];
         }
         return [];
       });`,
    )
  }

  closeSetupWindows(): Promise<void> {
    return this.chrome(
      `for (const win of [...Services.wm.getEnumerator(null)]) {
         if (/calendar-creation|calendar-properties-dialog/.test(win.location?.href ?? '')) win.close();
       }`,
    )
  }

  /** Die Namen aller Kalender, die Thunderbird kennt */
  calendarNames(): Promise<string[]> {
    return this.chrome(
      `${PRELUDE} return cal.manager.getCalendars().map((calendar) => calendar.name);`,
    )
  }

  /** Thunderbirds offene Rückfrage (etwa vor dem Entfernen eines Kalenders); `null`: keine */
  async openQuestion(): Promise<string | null> {
    try {
      const text = await this.thunderbird.marionette.send<{ value: string }>(
        'WebDriver:GetAlertText',
      )
      return text.value
    } catch {
      return null
    }
  }

  /** Beantwortet Thunderbirds offene Rückfrage mit dem ersten Knopf oder mit «Abbrechen» */
  async answerQuestion(isAccepted: boolean): Promise<void> {
    await this.thunderbird.marionette.send(
      isAccepted ? 'WebDriver:AcceptAlert' : 'WebDriver:DismissAlert',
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
