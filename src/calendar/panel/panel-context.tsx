// Das seitliche Feld gibt es einmal im Tab: Jeder Bereich kann es öffnen und zeigt es an.
import { type ComponentChildren, createContext } from 'preact'
import { useCallback, useContext, useState } from 'preact/hooks'
import type { Item, ItemType, MailLink } from '../../core/calendar/types'
import type { Find } from '../../core/detect/detect'
import type { Slot } from '../../core/find-time/slots'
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
import type { PanelTab } from '../linked/LinkedTab'

/** Was das Feld zusätzlich zeigt, wenn der Entwurf aus einer Mail kommt */
export interface PanelMail {
  finds: Find[]
  /** Der gewählte Fund; `-1`: keiner */
  chosen: number
  /** Verweis und ganzer Auszug, wie die Mail sie hergibt */
  source: MailLink
}

/** Die Vorschläge aus «Zeit finden», die mit den Angaben im Feld gebucht werden */
export interface Booking {
  slots: Slot[]
}

export interface PanelState {
  draft: Draft
  /** Der Vorgang: gleich vom Öffnen bis zum gelungenen Speichern, auch über einen Fehler hinweg */
  operation: string
  /** Die gezeigte Lasche; `linked` gilt nur, solange der Termin zu einer Gruppe gehört */
  tab: PanelTab
  /** Statt eines Eintrags entstehen mehrere: Datum und Zeit kommen aus den Vorschlägen */
  booking: Booking | null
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
  openItem(item: Item, tab?: PanelTab): void
  setTab(tab: PanelTab): void
  /** Ein neuer Termin, dessen Angaben für alle Vorschläge gelten */
  openBooking(booking: Booking): void
  /** Die Liste der Vorschläge hat sich bei offenem Formular geändert */
  setBookingSlots(slots: Slot[]): void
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

/** Ein Entwurf ohne Mail, Vorschläge oder zweite Lasche */
const PLAIN = { isStandard: false, tab: 'data', booking: null, mail: null } as const
const opened = () => ({ ...PLAIN, operation: crypto.randomUUID() })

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
    setState({ ...opened(), draft: newDraft(type, context, at), isStandard: !at })
  const openItem = useCallback(
    (item: Item, tab: PanelTab = 'data') => setState({ ...opened(), draft: draftOf(item), tab }),
    [],
  )
  const setTab = useCallback(
    (tab: PanelTab) => setState((current) => current && { ...current, tab }),
    [],
  )
  const openBooking = (booking: Booking) =>
    setState({ ...opened(), draft: newDraft('event', context), booking })
  const setBookingSlots = useCallback(
    (slots: Slot[]) =>
      setState((current) =>
        current?.booking ? { ...current, booking: { ...current.booking, slots } } : current,
      ),
    [],
  )
  const openDuplicate = useCallback(
    (item: Item) => setState({ ...opened(), draft: duplicated(draftOf(item)) }),
    [],
  )
  const duplicate = useCallback(
    () => setState((current) => current && { ...opened(), draft: duplicated(current.draft) }),
    [],
  )
  const openMail = useCallback(({ draft, finds, chosen }: MailDraft) => {
    if (!draft.mail) return
    // Ohne Fund gilt der Standard: Mit der Art wechselt dann auch die Zeit
    const mail = { finds, chosen, source: draft.mail }
    setState({ ...opened(), draft, isStandard: chosen < 0, mail })
  }, [])
  const chooseFind = (index: number) =>
    setState((current) => {
      const find = current?.mail?.finds[index]
      if (!current?.mail || !find) return current
      return {
        ...PLAIN,
        operation: current.operation,
        draft: withFind(current.draft, find, context),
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
    setTab,
    openBooking,
    setBookingSlots,
    openDuplicate,
    duplicate,
    openMail,
    chooseFind,
    update,
    close,
  }
  return <PanelContext.Provider value={api}>{children}</PanelContext.Provider>
}
