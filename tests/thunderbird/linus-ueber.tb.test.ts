// Linus-Kalender zusammen mit allen drei anderen Linus-Add-ins im selben Thunderbird: Jedes hat im
// Dialog «Einstellungen» seine Gruppe, und jede endet mit «Über» aus dem echten Add-in. Läuft nur,
// wenn alle drei Variablen auf einen Build zeigen (den Ordner `dist` des jeweiligen Add-ins):
//   LINUS_MAIL_DIST=… LINUS_VIEWER_DIST=… LINUS_SEARCH_DIST=… npx vitest run --project thunderbird linus-ueber
import fs from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

const DISTS = [
  process.env.LINUS_MAIL_DIST ?? '',
  process.env.LINUS_VIEWER_DIST ?? '',
  process.env.LINUS_SEARCH_DIST ?? '',
]
const hasAll = DISTS.every((dist) => dist !== '' && fs.existsSync(path.join(dist, 'manifest.json')))
const versionOf = (dist: string): string =>
  JSON.parse(fs.readFileSync(path.join(dist, 'manifest.json'), 'utf8')).version
const DIALOG = '[role="dialog"].setd'

let thunderbird: RunningThunderbird
let client: CalendarClient

/**
 * Öffnet «Über» einer Gruppe und darin eine der drei Laschen.
 * @returns Der Text der Lasche, sobald `part` darin steht
 */
async function about(
  slug: string | null,
  inner: 'changelog' | 'libraries' | 'about',
  part: string,
): Promise<string> {
  await client.click(`${DIALOG} #settings-tab-${slug ? `${slug}-` : ''}about`)
  return client.waitFor(`«${part}» unter «Über» von ${slug ?? 'Linus-Kalender'}`, async () => {
    await client.click(`${DIALOG} #about-tab-${inner}[aria-selected="false"]`)
    const [shown = ''] = await client.texts(`${DIALOG} .abt .apan`)
    return shown.includes(part) ? shown : null
  })
}

describe.skipIf(!hasAll)('«Über» mit den echten Linus-Add-ins', () => {
  beforeAll(async () => {
    thunderbird = await startThunderbird({ extraAddons: DISTS })
    client = new CalendarClient(thunderbird)
    await client.createCalendar('Arbeit', '#1f6feb')
    await client.openCalendarTab()
    await client.click('.tb [data-act="settings"]')
    await client.waitFor(
      'Gruppen aller Add-ins',
      async () => (await client.texts(`${DIALOG} .setn .grp`)).length === 4,
    )
  })
  afterAll(async () => {
    await thunderbird?.stop()
  })

  it('jedes Add-in hat eine Gruppe, auch Linus-Mail-Viewer ohne Einstellungen', async () => {
    expect(await client.texts(`${DIALOG} .setn .grp`)).toEqual([
      'Linus-Kalender',
      'Linus-Editor',
      'Linus-Mail-Viewer',
      'Linus-Suche',
    ])
    expect(await client.texts(`${DIALOG} .setn [id^="settings-tab-viewer-"]`)).toEqual(['Über'])
  })

  it('jede Gruppe endet mit einem einzigen «Über»; die drei alten Einträge sind weg', async () => {
    const tabs = await client.texts(`${DIALOG} .setn [role="tab"]`)
    expect(tabs.filter((tab) => tab === 'Über')).toHaveLength(4)
    expect(tabs).not.toContain('Change-Log')
    expect(tabs).not.toContain('3rd-Party Libraries')
    expect(tabs.at(-1)).toBe('Über')
  })

  it('zeigt bei Linus-Mail-Viewer dessen Change-Log, Pakete und Lizenz', async () => {
    const [, viewerDist = ''] = DISTS
    await about('viewer', 'changelog', `Installiert: Version ${versionOf(viewerDist)}`)
    // Auch der Viewer sieht selbst nach Neuerem; ob GitHub erreichbar ist, hängt vom Rechner ab
    const [note = ''] = await client.texts(`${DIALOG} .abt [role="status"]`)
    expect(note).toMatch(/neueste Version|nicht feststellen|steht bereit/)
    await about('viewer', 'libraries', 'pdfjs-dist')
    const text = await about('viewer', 'about', 'Based on Linus-Mail-Viewer')
    expect(text).toContain('Copyright (C) 2026 Li.O.')
    expect(text).toContain('GNU GENERAL PUBLIC LICENSE')
  })

  it('zeigt bei Linus-Editor und Linus-Suche deren Version', async () => {
    const [mailDist = '', , searchDist = ''] = DISTS
    expect(await about('editor', 'about', 'Based on Linus-Mail,')).toContain(
      `Version ${versionOf(mailDist)}`,
    )
    expect(await about('search', 'about', 'Based on Linus-Suche')).toContain(
      `Version ${versionOf(searchDist)}`,
    )
  })

  it('zeigt unter dem eigenen «Über» Linus-Kalender', async () => {
    const version = JSON.parse(fs.readFileSync('package.json', 'utf8')).version as string
    await about(null, 'changelog', `Installiert: Version ${version}`)
    expect(await about(null, 'about', 'Based on Linus-Kalender')).toContain(`Version ${version}`)
  })
})
