// «Kalender einrichten …» und «Mit Server synchronisieren»: Thunderbirds eigene Fenster und sein
// eigener Abgleich, mit der Meldung dazu. Gebraucht von der Seitenleiste und vom Befehlsmenü.
import type { SetupCommand } from '../core/calendar/setup-menu'
import { useActions } from './actions'
import { t, useApp } from './app-context'

/** Führt den Befehl aus und meldet, was daraus wurde; `null`: Hier gibt es das Einrichten nicht */
export function useSetup(): ((command: SetupCommand) => void) | null {
  const { setUp } = useApp()
  const { toast } = useActions()
  if (!setUp) return null
  return (command) => {
    const isRefresh = command.id === 'refresh'
    const about = [`setup\n${command.id}`]
    void setUp(command).then(
      (refreshed) => {
        if (isRefresh) toast(t(refreshed ? 'setupRefreshing' : 'setupNothingToRefresh'), { about })
      },
      (error: unknown) =>
        toast(
          t(
            isRefresh ? 'setupRefreshFailed' : 'setupFailed',
            error instanceof Error ? error.message : String(error),
          ),
          { about, isError: true },
        ),
    )
  }
}
