// Der Eintrag «Über» im Dialog «Einstellungen», einer je Add-in: drei Tabs mit Change-Log,
// verwendeten Paketen und dem Vermerk samt Lizenz. Gezeichnet wird, was das Add-in von sich sagt
// (`about.ts`); das eigene und die der anderen sehen darum gleich aus.
import { useEffect, useState } from 'preact/hooks'
import type { AboutChange, AboutLibrary, LinusAbout } from './about'

export interface AboutTexts {
  /** So heisst der Eintrag in der Seitenleiste */
  section: string
  tabChangelog: string
  tabLibraries: string
  tabAbout: string
  loading: string
  /** Das Add-in beschreibt sich nicht: zu alt, oder es antwortet nicht mehr */
  missing: string
  /** `$1`: die Version */
  version: string
  installed: string
  ready: string
  readyText: string
  latest: string
  checkFailed: string
  bundled: string
  tools: string
  toolsHint: string
  columnName: string
  columnVersion: string
  columnLicense: string
  columnLinks: string
  npm: string
  source: string
  /** `$1`: der Name des Pakets */
  npmOf: string
  sourceOf: string
  notice: string
  license: string
}

export const GERMAN_ABOUT_TEXTS: AboutTexts = {
  section: 'Über',
  tabChangelog: 'Change-Log',
  tabLibraries: '3rd-Party Libraries',
  tabAbout: 'Über',
  loading: 'Wird geladen …',
  missing:
    'Dieses Add-in nennt seine Angaben erst ab einer neueren Version. Aktualisiere es über ≡ → Add-ons und Themes → ⚙ → Nach Updates suchen.',
  version: 'Version $1',
  installed: 'Installiert: Version $1',
  ready: 'Version $1 steht bereit',
  readyText:
    'Thunderbird holt sie von selbst. Sofort geht es im Hauptfenster über ≡ → Add-ons und Themes → ⚙ → Nach Updates suchen. Das kommt dazu:',
  latest: 'Du hast die neueste Version.',
  checkFailed:
    'Ob es eine neuere Version gibt, liess sich nicht feststellen. Vielleicht fehlt die Verbindung zum Internet.',
  bundled: 'Im Add-in enthalten',
  tools: 'Nur für Entwicklung und Tests',
  toolsHint: 'Damit wird das Add-in gebaut und geprüft. Es enthält nichts davon.',
  columnName: 'Name',
  columnVersion: 'Version',
  columnLicense: 'Lizenz',
  columnLinks: 'Links',
  npm: 'npm',
  source: 'Quellcode',
  npmOf: 'npm-Seite von $1',
  sourceOf: 'Quellcode von $1',
  notice: 'Vermerk und Zusatz zur Namensnennung (NOTICE)',
  license: 'Lizenztext (LICENSE)',
}

const fill = (text: string, value: string): string => text.replace('$1', value)

const TABS = ['changelog', 'libraries', 'about'] as const
type Tab = (typeof TABS)[number]

interface AboutSectionProps {
  /** `null`: Das Add-in beschreibt sich nicht */
  load(): Promise<LinusAbout | null>
  texts: AboutTexts
  /** Öffnet eine Adresse im Browser */
  openLink(url: string): void
}

export function AboutSection({ load, texts, openLink }: AboutSectionProps) {
  const [about, setAbout] = useState<LinusAbout | 'loading' | null>('loading')
  const [tab, setTab] = useState<Tab>('changelog')
  useEffect(() => {
    let isCurrent = true
    load().then(
      (found) => isCurrent && setAbout(found),
      (error: unknown) => {
        console.error('[Linus] «Über» nicht geladen', error)
        if (isCurrent) setAbout(null)
      },
    )
    return () => {
      isCurrent = false
    }
  }, [load])

  if (about === 'loading') return <p class="hint">{texts.loading}</p>
  if (!about) return <p class="hint">{texts.missing}</p>

  const titles: Record<Tab, string> = {
    changelog: texts.tabChangelog,
    libraries: texts.tabLibraries,
    about: texts.tabAbout,
  }
  const onKeyDown = (event: KeyboardEvent) => {
    const at = TABS.indexOf(tab)
    const target = {
      ArrowRight: (at + 1) % TABS.length,
      ArrowLeft: (at + TABS.length - 1) % TABS.length,
      Home: 0,
      End: TABS.length - 1,
    }[event.key]
    const next = target === undefined ? undefined : TABS[target]
    if (!next) return
    event.preventDefault()
    event.stopPropagation()
    setTab(next)
    const list = event.currentTarget as HTMLElement
    list.querySelector<HTMLElement>(`[data-about="${next}"]`)?.focus()
  }
  const link = { openLink }

  return (
    <div class="abt">
      <div class="atabs" role="tablist" aria-label={about.name} onKeyDown={onKeyDown}>
        {TABS.map((name) => (
          <button
            key={name}
            type="button"
            role="tab"
            data-about={name}
            id={`about-tab-${name}`}
            aria-selected={name === tab}
            aria-controls="about-panel"
            tabIndex={name === tab ? 0 : -1}
            onClick={() => setTab(name)}
          >
            {titles[name]}
          </button>
        ))}
      </div>
      <div id="about-panel" class="apan" role="tabpanel" aria-labelledby={`about-tab-${tab}`}>
        {tab === 'changelog' && <Changelog about={about} texts={texts} />}
        {tab === 'libraries' && <Libraries about={about} texts={texts} {...link} />}
        {tab === 'about' && <Legal about={about} texts={texts} {...link} />}
      </div>
    </div>
  )
}

interface PartProps {
  about: LinusAbout
  texts: AboutTexts
}

function Changelog({ about, texts }: PartProps) {
  const [latest] = about.newer ?? []
  return (
    <>
      {about.newer !== undefined && (
        <div role="status">
          {about.newer === null ? (
            <p class="hint">{texts.checkFailed}</p>
          ) : latest ? (
            <section class="upd">
              <h3>{fill(texts.ready, latest.version)}</h3>
              <p>{texts.readyText}</p>
              <Entries entries={about.newer} />
            </section>
          ) : (
            <p class="hint">{texts.latest}</p>
          )}
        </div>
      )}
      <h3>{fill(texts.installed, about.version)}</h3>
      <Entries entries={about.changelog} />
    </>
  )
}

function Entries({ entries }: { entries: readonly AboutChange[] }) {
  return (
    <>
      {entries.map(({ version, date, changes }) => (
        <section key={version} class="clog">
          <h4>
            {version} <time dateTime={date}>{date.split('-').reverse().join('.')}</time>
          </h4>
          <ul>
            {changes.map((change) => (
              <li key={change}>{change}</li>
            ))}
          </ul>
        </section>
      ))}
    </>
  )
}

interface LinkProps {
  url: string
  label?: string
  children: string
  openLink(url: string): void
}

/** Ein Link, der im Browser aufgeht statt im Tab des Add-ins; auch mit der mittleren Maustaste */
function WebLink({ url, label, children, openLink }: LinkProps) {
  const open = (event: MouseEvent) => {
    if (event.button === 2) return
    event.preventDefault()
    openLink(url)
  }
  return (
    <a href={url} title={url} aria-label={label} onClick={open} onAuxClick={open}>
      {children}
    </a>
  )
}

function Libraries({ about, texts, openLink }: PartProps & { openLink(url: string): void }) {
  const table = (list: readonly AboutLibrary[]) => (
    <table class="libs">
      <thead>
        <tr>
          <th scope="col">{texts.columnName}</th>
          <th scope="col">{texts.columnVersion}</th>
          <th scope="col">{texts.columnLicense}</th>
          <th scope="col">{texts.columnLinks}</th>
        </tr>
      </thead>
      <tbody>
        {list.map(({ name, version, license, npmUrl, sourceUrl }) => (
          <tr key={name}>
            <th scope="row">{name}</th>
            <td>{version}</td>
            <td>{license}</td>
            <td>
              <WebLink url={npmUrl} label={fill(texts.npmOf, name)} openLink={openLink}>
                {texts.npm}
              </WebLink>
              {sourceUrl && (
                <WebLink url={sourceUrl} label={fill(texts.sourceOf, name)} openLink={openLink}>
                  {texts.source}
                </WebLink>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
  const { bundled, tools, note } = about.libraries
  return (
    <>
      <h3>{texts.bundled}</h3>
      {bundled.length > 0 && table(bundled)}
      {note && <p class="hint">{note}</p>}
      {tools.length > 0 && (
        <>
          <h3>{texts.tools}</h3>
          <p class="hint">{texts.toolsHint}</p>
          {table(tools)}
        </>
      )}
    </>
  )
}

function Legal({ about, texts, openLink }: PartProps & { openLink(url: string): void }) {
  return (
    <>
      <h3>{about.name}</h3>
      <p class="ver">{fill(texts.version, about.version)}</p>
      <p class="copyright">
        {about.copyright}
        {about.repository && (
          <>
            <br />
            <WebLink url={about.repository} openLink={openLink}>
              {about.repository}
            </WebLink>
          </>
        )}
      </p>
      {about.licenseNote && <p>{about.licenseNote}</p>}
      {about.notice && (
        <details>
          <summary>{texts.notice}</summary>
          <pre class="legal">{about.notice}</pre>
        </details>
      )}
      {about.license && (
        <details>
          <summary>{texts.license}</summary>
          <pre class="legal">{about.license}</pre>
        </details>
      )}
    </>
  )
}
