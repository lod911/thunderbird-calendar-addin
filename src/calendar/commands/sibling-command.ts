// Ein Befehl, der einem anderen Linus-Add-in gehört (K12.14): Es führt ihn selbst aus und holt
// sein Fenster nach vorn. Führt es ihn nicht aus, steht das in einer Meldung.
import { useActions } from '../actions'
import { t, useApp } from '../app-context'

export function useSiblingCommand(): (addonId: string, id: string) => void {
  const { siblings } = useApp()
  const { toast } = useActions()
  return (addonId, id) =>
    void siblings.runCommand(addonId, id).then((isDone) => {
      if (!isDone) toast(t('commandSiblingFailed'), { isError: true })
    })
}
