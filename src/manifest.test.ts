import { describe, expect, it } from 'vitest'
import pkg from '../package.json'
import messagesJson from './_locales/de/messages.json'
import page from './calendar/settings.html?raw'
import manifestJson from './manifest.json'

const manifest: Record<string, unknown> = manifestJson
const messages: Record<string, { message: string } | undefined> = messagesJson

describe('manifest.json', () => {
  it('ist ein Manifest V3', () => {
    expect(manifest.manifest_version).toBe(3)
  })

  it('hat die feste Add-in-Kennung calendar-addin@lod911', () => {
    expect(manifest).toMatchObject({
      browser_specific_settings: { gecko: { id: 'calendar-addin@lod911' } },
    })
  })

  it('verlangt mindestens Thunderbird 153.0', () => {
    expect(manifest).toMatchObject({
      browser_specific_settings: { gecko: { strict_min_version: '153.0' } },
    })
  })

  it('aktualisiert sich über updates.json im neuesten Release des eigenen Repositories', () => {
    expect(manifest).toMatchObject({
      browser_specific_settings: {
        gecko: {
          update_url:
            'https://github.com/lod911/thunderbird-calendar-addin/releases/latest/download/updates.json',
        },
      },
    })
  })

  it('nennt den Autor wie im Urhebervermerk und das Repository als Webseite', () => {
    expect(manifest.author).toBe('Li.O.')
    expect(manifest.homepage_url).toBe('https://github.com/lod911/thunderbird-calendar-addin')
  })

  it('hat dieselbe Version wie package.json', () => {
    expect(manifest.version).toBe(pkg.version)
  })

  it('verlangt nur die Rechte, die es braucht, und keinen Zugriff auf Webseiten', () => {
    // Jedes Recht steht mit seinem Grund im README (V133)
    expect(manifest.permissions).toEqual([
      'storage',
      'messagesRead',
      'menus',
      'compose',
      'scripting',
      // Anschriften als Vorschläge im Feld «Ort» (K10.4)
      'addressBooks',
    ])
    expect(manifest.host_permissions).toBeUndefined()
  })

  it('zeigt bei der Mail einen Knopf «Termin / Aufgabe» mit Menü (V134, K9.9)', () => {
    // Die Beschriftung endet mit einem breiten Leerzeichen: Platz für den Pfeil des Menüs
    expect(messages.mailActionTitle?.message).toBe('Termin / Aufgabe')
    expect(messages.mailActionLabel?.message).toBe('Termin / Aufgabe\u2003')
    expect(manifest.message_display_action).toEqual({
      default_title: '__MSG_mailActionTitle__',
      default_label: '__MSG_mailActionLabel__',
      default_icon: 'assets/icon.svg',
      type: 'menu',
    })
  })

  it('bringt vier Experimente mit: Kalender, Übernahme des alten, Befehle an der Mail, Bereichsleiste', () => {
    expect(manifest.experiment_apis).toEqual({
      calendarData: {
        schema: 'experiment/calendar-data.json',
        parent: {
          scopes: ['addon_parent'],
          script: 'experiment/calendar-data.js',
          paths: [['calendarData']],
        },
      },
      oldCalendar: {
        schema: 'experiment/old-calendar.json',
        parent: {
          scopes: ['addon_parent'],
          script: 'experiment/old-calendar.js',
          paths: [['oldCalendar']],
        },
      },
      mailTools: {
        schema: 'experiment/mail-tools.json',
        parent: {
          scopes: ['addon_parent'],
          script: 'experiment/mail-tools.js',
          // Setzt die Menüs zuoberst ins Rechtsklick-Menü, noch vor dem Hintergrundskript (K8.7)
          events: ['startup'],
          paths: [['mailTools']],
        },
      },
      spaceButtons: {
        schema: 'experiment/space-buttons.json',
        parent: {
          scopes: ['addon_parent'],
          script: 'experiment/space-buttons.js',
          // Die eigenen Knöpfe stehen direkt unter «Mail», sobald Thunderbird sie einsetzt
          events: ['startup'],
          paths: [['spaceButtons']],
        },
      },
    })
  })

  it('lädt in Add-in-Seiten keine Bilder oder Skripte von aussen (offline)', () => {
    const csp = (manifest.content_security_policy as { extension_pages: string }).extension_pages
    expect(csp).toContain("script-src 'self'")
    expect(csp).toContain("img-src 'self' data: blob:")
    // Aus dem Netz nur der veröffentlichte Change-Log (platform/published-changelog.test.ts) und,
    // wenn eingeschaltet, die Ortsvorschläge (platform/places.test.ts)
    expect(csp).toContain(
      "connect-src 'self' https://api3.geo.admin.ch/rest/services/api/SearchServer https://photon.komoot.io/api/ https://api.github.com/repos/lod911/",
    )
    expect(csp.match(/https?:|wss?:|\*/g)).toEqual(['https:', 'https:', 'https:'])
  })

  it('öffnet über den Schraubenschlüssel der Add-on-Verwaltung einen eigenen Tab mit den Einstellungen', () => {
    expect(manifest.options_ui).toEqual({ page: 'calendar/settings.html', open_in_tab: true })
    expect(page).toContain('data-page="settings"')
    expect(page).toContain('src="./main.tsx"')
  })

  it('findet jeden __MSG_…__-Schlüssel in _locales/de', () => {
    const keys = [...JSON.stringify(manifest).matchAll(/__MSG_(\w+)__/g)].map((m) => m[1] ?? '')
    expect(keys.length).toBeGreaterThan(0)
    for (const key of keys) {
      expect(messages[key]?.message, key).toBeTruthy()
    }
  })

  it('nimmt Name und Beschreibung aus _locales/de', () => {
    expect(manifest.default_locale).toBe('de')
    for (const field of ['name', 'description'] as const) {
      const key = String(manifest[field]).match(/^__MSG_(\w+)__$/)?.[1]
      expect(key, field).toBeDefined()
      expect(messages[key ?? '']?.message, field).toBeTruthy()
    }
  })
})
