// Hilfen für die Prüfungen im echten Thunderbird: Skripte im Innern von Thunderbird und in der
// Seite des Kalender-Tabs ausführen. Die Skripte sind Text, weil TypeScript Services, Cc, Ci und
// `content` nicht kennt. Nur Test-Werkzeug, nicht Teil des Add-ins.
import { ADDON_ID, type RunningThunderbird } from './thunderbird'

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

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

  async waitFor<T>(what: string, check: () => Promise<T>, timeoutMs = 20_000): Promise<T> {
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
