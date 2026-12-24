// Das seitliche Feld gibt es einmal im Tab: Jeder Bereich kann es öffnen und zeigt es an.
import { type ComponentChildren, createContext } from 'preact'
import { useCallback, useContext, useState } from 'preact/hooks'
import type { Item, ItemType } from '../../core/calendar/types'
import { type Draft, type DraftContext, draftOf, newDraft } from '../../core/panel/draft'
import type { PickView } from '../../core/pick/pick'
import { useApp } from '../app-context'

export interface PanelState {
  draft: Draft
  /** Ein neuer Entwurf, dessen Zeit noch der Standard ist: Mit der Art wechselt auch die Zeit */
  isStandard: boolean
}

export interface PanelApi {
  state: PanelState | null
  /** Die Ansicht, die das Overlay «Wann?» zuletzt zeigte */
  pickView: PickView
  setPickView(view: PickView): void
  openNew(type: ItemType, at?: { startMs: number; endMs: number }): void
  openItem(item: Item): void
  /** @param keepsStandard Die Änderung fasst Datum und Zeit nicht an */
  update(change: (draft: Draft) => Draft, keepsStandard?: boolean): void
  close(): void
}

const PanelContext = createContext<PanelApi | null>(null)

export function usePanel(): PanelApi {
  const panel = useContext(PanelContext)
  if (!panel) throw new Error('PanelContext fehlt')
  return panel
}

/** Was die Regeln des Entwurfs wissen müssen: Einstellungen, Kalender, heute */
export function useDraftContext(): DraftContext {
  const { store, settings, now } = useApp()
  return { settings, calendars: store.calendars, nowMs: now() }
}

export function PanelProvider({ children }: { children: ComponentChildren }) {
  const context = useDraftContext()
  const [state, setState] = useState<PanelState | null>(null)
  const [pickView, setPickView] = useState<PickView>('week')

  const openNew = (type: ItemType, at?: { startMs: number; endMs: number }) =>
    setState({ draft: newDraft(type, context, at), isStandard: !at })
  const openItem = useCallback(
    (item: Item) => setState({ draft: draftOf(item), isStandard: false }),
    [],
  )
  const update = useCallback(
    (change: (draft: Draft) => Draft, keepsStandard = false) =>
      setState(
        (current) =>
          current && {
            draft: change(current.draft),
            isStandard: current.isStandard && keepsStandard,
          },
      ),
    [],
  )
  const close = useCallback(() => setState(null), [])

  const api: PanelApi = { state, pickView, setPickView, openNew, openItem, update, close }
  return <PanelContext.Provider value={api}>{children}</PanelContext.Provider>
}
