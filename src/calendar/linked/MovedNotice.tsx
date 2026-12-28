// Ein verknüpfter Termin wurde verschoben: Die Meldung nennt dazu die anderen, die bleiben (E36).
import { useEffect } from 'preact/hooks'
import { describeWhen } from '../../core/format/format'
import { othersOf } from '../../core/linked/linked'
import { useActions } from '../actions'
import { t, useApp, useAreas } from '../app-context'
import { usePanel } from '../panel/panel-context'
import { ownLinkId } from './linked-actions'

/** Mehr Zeilen verdecken den Kalender; «Anzeigen» führt zur ganzen Liste */
const MAX_LINES = 5

/** Ergänzt die Meldung, sobald die Gruppe gelesen ist: Das erste Lesen kann eine Sekunde dauern */
export function MovedNotice() {
  const { store } = useApp()
  const { moved, extendToast } = useActions()
  const areas = useAreas()
  const panel = usePanel()

  useEffect(() => {
    if (moved?.item.type !== 'event') return
    const { item, toastId } = moved
    const linkId = ownLinkId(item)
    if (!linkId) return
    store
      .linked(linkId)
      .then((group) => {
        const others = othersOf(item, group)
        if (others.length === 0) return
        const lines = others.slice(0, MAX_LINES).map((other) => describeWhen(other, t))
        if (others.length > MAX_LINES) lines.push(t('linkedMore', others.length - MAX_LINES))
        extendToast(toastId, {
          list: { title: t('linkedStay'), lines },
          more: {
            label: t('bookedShow'),
            run: () => {
              areas?.show(item)
              panel.openItem(item, 'linked')
            },
          },
        })
      })
      .catch((error: unknown) => {
        console.error('[Linus-Kalender] Verknüpfte Termine nicht gelesen', error)
      })
  }, [moved])

  return null
}
