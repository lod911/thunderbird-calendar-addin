// Lasche «Change-Log»: die Neuerungen bis zur installierten Version, darüber eine neuere.
import { useEffect, useState } from 'preact/hooks'
import installedChangelog from '../../changelog.json'
import {
  type ChangelogEntry,
  entriesAfter,
  entriesUpTo,
  parseChangelog,
} from '../../core/changelog/changelog'
import { t, useApp } from '../app-context'

type Check = 'running' | 'failed' | { newer: ChangelogEntry[] }

export default function ChangelogTab() {
  const { about } = useApp()
  const [check, setCheck] = useState<Check>('running')
  useEffect(() => {
    let isCurrent = true
    about
      .loadPublishedChangelog()
      .then((published) => entriesAfter(parseChangelog(published), about.version))
      .then(
        (newer) => isCurrent && setCheck({ newer }),
        (error: unknown) => {
          console.warn('[Linus-Kalender] Neue Version nicht geprüft', error)
          if (isCurrent) setCheck('failed')
        },
      )
    return () => {
      isCurrent = false
    }
  }, [about])

  return (
    <>
      <div role="status">
        <UpdateNote check={check} />
      </div>
      <h3>{t('changelogInstalled', about.version)}</h3>
      <Entries entries={entriesUpTo(parseChangelog(installedChangelog), about.version)} />
    </>
  )
}

function UpdateNote({ check }: { check: Check }) {
  if (check === 'running') return <p class="hint">{t('changelogChecking')}</p>
  if (check === 'failed') return <p class="hint">{t('changelogCheckFailed')}</p>
  const [latest] = check.newer
  if (!latest) return <p class="hint">{t('changelogLatest')}</p>
  return (
    <section class="upd">
      <h3>{t('changelogReady', latest.version)}</h3>
      <p>{t('changelogReadyText')}</p>
      <Entries entries={check.newer} />
    </section>
  )
}

function Entries({ entries }: { entries: readonly ChangelogEntry[] }) {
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
