import { type ChangelogEntry, releasesToChangelog } from '../core/changelog/changelog'

/**
 * Die Seite «Releases» des Repositories, gelesen über die offene Schnittstelle von GitHub. Nur sie
 * erlaubt den Abruf aus einer Add-in-Seite ohne eigenes Recht. Die CSP erlaubt nur diesen Ordner.
 */
export const PUBLISHED_RELEASES_URL =
  'https://api.github.com/repos/lod911/thunderbird-calendar-addin/releases?per_page=100'

const TIMEOUT_MS = 10_000

/** Holt die Liste der veröffentlichten Versionen. Der einzige Netzzugriff des Add-ins. */
export async function loadPublishedChangelog(): Promise<ChangelogEntry[]> {
  const response = await fetch(PUBLISHED_RELEASES_URL, {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (!response.ok) throw new Error(`Change-Log nicht abrufbar: HTTP ${response.status}`)
  return releasesToChangelog(await response.json())
}
