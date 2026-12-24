// Lasche «3rd-Party Libraries»: die verwendeten Pakete mit npm-Seite und Quellcode.
import libraries from 'virtual:libraries'
import { t } from '../app-context'
import { WebLink } from './WebLink'

type Library = (typeof libraries.bundled)[number]

export default function LibrariesTab() {
  return (
    <>
      <h3>{t('librariesBundled')}</h3>
      <LibraryTable list={libraries.bundled} />
      <p class="hint">{t('librariesEditor')}</p>
      <h3>{t('librariesTools')}</h3>
      <p class="hint">{t('librariesToolsHint')}</p>
      <LibraryTable list={libraries.tools} />
    </>
  )
}

function LibraryTable({ list }: { list: readonly Library[] }) {
  return (
    <table class="libs">
      <thead>
        <tr>
          <th scope="col">{t('librariesName')}</th>
          <th scope="col">{t('librariesVersion')}</th>
          <th scope="col">{t('librariesLicense')}</th>
          <th scope="col">{t('librariesLinks')}</th>
        </tr>
      </thead>
      <tbody>
        {list.map(({ name, version, license, npmUrl, sourceUrl }) => (
          <tr key={name}>
            <th scope="row">{name}</th>
            <td>{version}</td>
            <td>{license}</td>
            <td>
              <WebLink url={npmUrl} label={t('librariesNpmOf', name)}>
                {t('librariesNpm')}
              </WebLink>
              {sourceUrl && (
                <WebLink url={sourceUrl} label={t('librariesSourceOf', name)}>
                  {t('librariesSource')}
                </WebLink>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
