// Lasche «Über»: Urhebervermerk und Lizenz. NOTICE verlangt den Vermerk in der Oberfläche.
import license from '../../../LICENSE?raw'
import notice from '../../../NOTICE?raw'
import { t, useApp } from '../app-context'
import { WebLink } from './WebLink'

const REPOSITORY = 'https://github.com/lod911/thunderbird-calendar-addin'

export default function AboutTab() {
  const { about } = useApp()
  return (
    <>
      <h3>{t('extensionName')}</h3>
      <p>{t('aboutVersion', about.version)}</p>
      <p class="copyright">
        Copyright (C) 2026 Li.O.
        <br />
        <WebLink url={REPOSITORY}>{REPOSITORY}</WebLink>
      </p>
      <p>{t('aboutLicenseText')}</p>
      <details>
        <summary>{t('aboutNotice')}</summary>
        <pre class="legal">{notice}</pre>
      </details>
      <details>
        <summary>{t('aboutLicense')}</summary>
        <pre class="legal">{license}</pre>
      </details>
    </>
  )
}
