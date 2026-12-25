// Das seitliche Feld gibt es einmal im Tab: Jeder Bereich kann es öffnen und zeigt es an.
import { type ComponentChildren, createContext } from 'preact'
import { useCallback, useContext, useState } from 'preact/hooks'
import type { Item, ItemType, MailLink } from '../../core/calendar/types'
import type { Find } from '../../core/detect/detect'
import type { MailDraft } from '../../core/mail/mail-draft'
import {
  type Draft,
  type DraftContext,
  draftOf,
  duplicated,
  newDraft,
  type Times,
  withFind,
} from '../../core/panel/draft'
import type { PickView } from '../../core/pick/pick'
import { useApp } from '../app-context'

/** Was das Feld zusätzlich zeigt, wenn der Entwurf aus einer Mail kommt */
export interface PanelMail {
  finds: Find[]
  /** Der gewählte Fund; `-1`: keiner */
  chosen: number
  /** Verweis und ganzer Auszug, wie die Mail sie hergibt */
  source: MailLink
}

export interface PanelState {
  draft: Draft
  /** Ein neuer Entwurf, dessen Zeit noch der Standard ist: Mit der Art wechselt auch die Zeit */
  isStandard: boolean
  /** `null`: kein Entwurf aus einer Mail */
  mail: PanelMail | null
}

export interface PanelApi {
  state: PanelState | null
  /** Die Ansicht, die das Overlay «Wann?» zuletzt zeigte */
  pickView: PickView
  setPickView(view: PickView): void
  openNew(type: ItemType, at?: Partial<Times>): void
  openItem(item: Item): void
  /** Das Duplikat eines Eintrags als neuer Entwurf: unverändert und noch nicht geschrieben */
  openDuplicate(item: Item): void
  /** Macht aus dem Entwurf im Feld ein Duplikat, mit allem, was dort gerade steht */
  duplicate(): void
  /** Der Entwurf aus einer Mail, mit seinen Funden */
  openMail(mail: MailDraft): void
  /** Übernimmt Tag und Zeit eines Fundes aus dem Mailtext */
  chooseFind(index: number): void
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

  const openNew = (type: ItemType, at?: Partial<Times>) =>
    setState({ draft: newDraft(type, context, at), isStandard: !at, mail: null })
  const openItem = useCallback(
    (item: Item) => setState({ draft: draftOf(item), isStandard: false, mail: null }),
    [],
  )
  const openDuplicate = useCallback(
    (item: Item) => setState({ draft: duplicated(draftOf(item)), isStandard: false, mail: null }),
    [],
  )
  const duplicate = useCallback(
    () =>
      setState(
        (current) => current && { draft: duplicated(current.draft), isStandard: false, mail: null },
      ),
    [],
  )
  const openMail = useCallback(({ draft, finds, chosen }: MailDraft) => {
    if (!draft.mail) return
    // Ohne Fund gilt der Standard: Mit der Art wechselt dann auch die Zeit
    setState({ draft, isStandard: chosen < 0, mail: { finds, chosen, source: draft.mail } })
  }, [])
  const chooseFind = (index: number) =>
    setState((current) => {
      const find = current?.mail?.finds[index]
      if (!current?.mail || !find) return current
      return {
        draft: withFind(current.draft, find, context),
        isStandard: false,
        mail: { ...current.mail, chosen: index },
      }
    })
  const update = useCallback(
    (change: (draft: Draft) => Draft, keepsStandard = false) =>
      setState(
        (current) =>
          current && {
            ...current,
            draft: change(current.draft),
            isStandard: current.isStandard && keepsStandard,
          },
      ),
    [],
  )
  const close = useCallback(() => setState(null), [])

  const api: PanelApi = {
    state,
    pickView,
    setPickView,
    openNew,
    openItem,
    openDuplicate,
    duplicate,
    openMail,
    chooseFind,
    update,
    close,
  }
  return <PanelContext.Provider value={api}>{children}</PanelContext.Provider>
}
