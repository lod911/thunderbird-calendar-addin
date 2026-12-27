// Der Dialog «Einstellungen» (V37, V62, V69) ist der gemeinsame Baustein aller Linus-Add-ins
// (`src/linus-common`). Hier steht nur, was Linus-Kalender dazugibt: seine Einstellungen, wie
// `core/settings/describe.ts` sie beschreibt, was es unter «Über» von sich sagt
// (`platform/about.ts`), seine Texte und der Weg zu den anderen Add-ins (K8.8, K12.3).
import { useMemo } from 'preact/hooks'
import { LINUS_CALENDAR_ID, LINUS_MAIL_ID } from '../../core/settings/conversation'
import { describeSettings, withSetting } from '../../core/settings/describe'
import { SettingsDialog as LinusSettings } from '../../linus-common/SettingsDialog'
import { t, useApp } from '../app-context'
import { useDraggable } from '../feedback/drag-dialog'
import '../../linus-common/settings-dialog.css'

/**
 * Ohne eigene Farbe ist der heutige Tag in der Akzentfarbe getönt (hell und dunkel verschieden);
 * das Farbfeld zeigt dann sie.
 */
function defaultTodayColor(): string {
  const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()
  return /^#[0-9a-f]{6}$/i.test(accent) ? accent.toLowerCase() : '#1f6feb'
}

const MAIL_SECTION = 'mail'

interface SettingsDialogProps {
  onClose(): void
  /** Der Dialog ist der einzige Inhalt eines Tabs (`SettingsPage`) */
  asPage?: boolean
}

export function SettingsDialog({ onClose, asPage = false }: SettingsDialogProps) {
  const { about, now, siblings, settings, updateSettings, store, takeover } = useApp()
  // Erst beim Öffnen von «Über» geholt: Change-Log, Pakete und Lizenz gehören nicht in den Start
  const describeSelf = useMemo(
    () => async () => {
      const { describeAbout } = await import('../../platform/about')
      return describeAbout({
        name: t('extensionName'),
        version: about.version,
        licenseNote: t('aboutLicenseText'),
        libraryNote: t('librariesEditor'),
        loadPublished: about.loadPublishedChangelog,
      })
    },
    [about],
  )
  // Einmal je Öffnen: Der heutige Tag dient den Datumsformaten nur als Beispiel
  const nowMs = useMemo(() => (now ?? Date.now)(), [])
  const todayColorDefault = useMemo(defaultTodayColor, [])
  const context = { t, nowMs, calendars: store.calendars, takeover, todayColorDefault }
  const described = describeSettings(settings, context)
  // «Aus der Mail» steht im eigenen Dialog auch ohne Kalender auf einem Server und sagt, warum
  const hasExcerpts = described.some((section) => section.id === MAIL_SECTION)
  const sections = hasExcerpts
    ? described
    : [...described, { id: MAIL_SECTION, title: t('settingsTabMail'), fields: [] }]
  return (
    <LinusSettings
      own={{
        id: LINUS_CALENDAR_ID,
        name: t('settingsGroupCalendar'),
        sections,
        change: (key, value) => {
          const changed = withSetting(settings, context, key, value)
          if (changed) updateSettings(changed)
        },
        hints: {
          newItems: t('settingsHint'),
          ...(!hasExcerpts && { [MAIL_SECTION]: t('settingsExcerptLocal') }),
        },
        about: describeSelf,
      }}
      siblings={siblings}
      openLink={about.openLink}
      texts={{
        title: t('settingsTitle'),
        close: t('buttonClose'),
        search: t('settingsSearch'),
        searchShort: t('settingsSearchShort'),
        searchNone: t('settingsSearchNone'),
        searchOpen: t('settingsSearchOpen'),
        loading: t('settingsLoading'),
        loadFailed: t('settingsLoadFailed'),
        colorReset: t('settingsTodayColorReset'),
      }}
      // Linus-Mail kann seine Einstellungen auf einen anderen Computer übertragen; der Satz sagt, wo
      siblingHint={(addonId, name) =>
        addonId === LINUS_MAIL_ID ? t('settingsMailHint') : t('settingsSiblingHint', name)
      }
      // Im eigenen Tab gibt es nichts, wovor sich der Dialog verschieben liesse
      {...(asPage ? { asPage } : { useFrame: useDraggable })}
      onClose={onClose}
    />
  )
}
