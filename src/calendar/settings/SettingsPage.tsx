// Der Tab, den der Schraubenschlüssel in Thunderbirds Add-on-Verwaltung öffnet: nur der Dialog
// «Einstellungen», derselbe wie im Kalender-Tab, mit Linus-Kalender zuoberst.
import { useStoreVersion } from '../app-context'
import { AppShell, type ShellProps } from '../CalendarApp'
import { SettingsDialog } from './SettingsDialog'

export function SettingsPage({ onClose, ...shell }: ShellProps & { onClose(): void }) {
  // Die Kalender kommen nach dem ersten Zeichnen; «Aus der Mail» braucht sie
  useStoreVersion(shell.store)
  return (
    <AppShell {...shell}>
      <SettingsDialog asPage onClose={onClose} />
    </AppShell>
  )
}
