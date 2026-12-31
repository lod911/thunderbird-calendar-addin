// Das seitliche Feld gibt es einmal im Tab: Jeder Bereich kann es öffnen und zeigt es an.
import { type ComponentChildren, createContext } from 'preact'
import { useCallback, useContext, useEffect, useRef, useState } from 'preact/hooks'
import type { Item, ItemType, MailLink } from '../../core/calendar/types'
import type { Find } from '../../core/detect/detect'
import type { Slot } from '../../core/find-time/slots'
import type { MailDraft } from '../../core/mail/mail-draft'
import {
  continued,
  type Draft,
  type DraftContext,
  draftOf,
  duplicated,
  isBegun,
  isChangedSince,
  newDraft,
  type Times,
  withFind,
} from '../../core/panel/draft'
import type { PickView } from '../../core/pick/pick'
import { itemKey } from '../../core/view-cache/view-cache'
import { useActions } from '../actions'
import { t, useApp } from '../app-context'
import type { PanelTab } from '../linked/LinkedTab'
import { useOtherTab } from './use-other-tab'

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
  /** Der Entwurf, mit dem das Feld aufging: Was davon abweicht, hat der User eingegeben */
  origin: Draft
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

/** Ein angefangener Eintrag, der einem anderen Platz gemacht hat, und seine Meldung (E39) */
interface Shelved {
  state: PanelState
  toastId: number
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
  /** Der User schliesst das Feld: Was darin steht, ist verworfen */
  close(): void
  /** Der offene Eintrag wird gerade geschrieben; bis zur Antwort gilt, was im Feld steht */
  isWriting: boolean
  /**
   * Schreibt oder löscht den Eintrag eines Vorgangs. Gelingt es, ist er erledigt: Das Feld
   * schliesst. Hat es inzwischen gewechselt, bleibt es offen, und nur die beiseitegelegte
   * Fassung verschwindet.
   * @param run Liefert den gespeicherten Eintrag oder ob es gelungen ist
   * @param saving Der Stand, der gespeichert wird. Hat der User ihn inzwischen weiter geändert,
   *   ist der Vorgang nicht erledigt: Er bearbeitet dann den gespeicherten Eintrag. Ein zweites
   *   Speichern während des ersten geschieht nicht.
   * @param reopened Liefert dafür den Eintrag, der danach im Feld steht
   * @returns ob das Feld dabei geschlossen hat
   */
  write(
    operation: string,
    run: () => Promise<Item | boolean | null>,
    saving?: Draft,
    reopened?: (saved: Item) => Promise<Item>,
  ): Promise<boolean>
}

/** Ein Entwurf ohne Mail, Vorschläge oder zweite Lasche */
const PLAIN = { isStandard: false, tab: 'data', booking: null, mail: null } as const
const opened = (draft: Draft): PanelState => ({
  ...PLAIN,
  operation: crypto.randomUUID(),
  draft,
  origin: draft,
})

const keyOf = ({ draft }: PanelState): string | null => draft.item && itemKey(draft.item)

/** Länger wird ein Titel in der Meldung nicht: Sie soll auch im schmalen Fenster klein bleiben */
const MAX_TITLE = 60
const shortened = (title: string): string =>
  title.length > MAX_TITLE ? `${title.slice(0, MAX_TITLE - 1).trimEnd()}…` : title

const isStateBegun = ({ draft, origin }: PanelState): boolean => isBegun(draft, origin)

/** Was die Meldung zu einem beiseitegelegten Eintrag sagt */
function shelvedText({ draft }: PanelState): string {
  const title = draft.title.trim() || draft.item?.title.trim()
  if (title) return t('panelKept', shortened(title))
  return t(draft.type === 'task' ? 'panelKeptTask' : 'panelKeptEvent')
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

/** Was das Feld zeigt und was dafür beiseitegelegt ist. Jeder Wechsel geht durch `show`. */
function usePanelState() {
  const { otherTab } = useApp()
  const { toast, dismissToast, isAsking } = useActions()
  const [state, setState] = useState<PanelState | null>(null)
  /** Immer der neueste Stand, auch wenn zwei Aufrufe vor dem Zeichnen kommen */
  const current = useRef<PanelState | null>(null)
  const shelf = useRef(new Map<string, Shelved>())

  /** Sagt der anderen Lasche den neuen Stand, sobald der laufende Wechsel ganz durch ist */
  const tellChange = useCallback(() => queueMicrotask(() => otherTab?.changed()), [otherTab])
  const put = useCallback(
    (next: PanelState | null) => {
      current.current = next
      setState(next)
      tellChange()
    },
    [tellChange],
  )
  const change = useCallback(
    (step: (open: PanelState) => PanelState) => {
      if (current.current) put(step(current.current))
    },
    [put],
  )

  /** Nimmt eine beiseitegelegte Fassung samt ihrer Meldung weg */
  const unshelve = useCallback(
    (operation: string) => {
      const shelved = shelf.current.get(operation)
      if (!shelved) return
      shelf.current.delete(operation)
      dismissToast(shelved.toastId)
      tellChange()
    },
    [dismissToast, tellChange],
  )

  const show = useCallback(
    (wanted: PanelState) => {
      const open = current.current
      const isOpenBegun = open !== null && isStateBegun(open)
      const key = keyOf(wanted)
      if (open && key !== null && key === keyOf(open)) {
        // Derselbe Eintrag: Eingaben bleiben, es wechselt höchstens die Lasche
        const same = isOpenBegun ? { ...open, tab: wanted.tab } : wanted
        return put({ ...same, operation: open.operation })
      }
      // Nie zwei Fassungen desselben Eintrags: Die beiseitegelegte geht vor
      const kept =
        key === null
          ? undefined
          : [...shelf.current.values()].find((shelved) => keyOf(shelved.state) === key)
      const next = kept ? { ...kept.state, tab: wanted.tab } : wanted
      unshelve(next.operation)
      if (open && isOpenBegun) {
        const { operation } = open
        const toastId = toast(shelvedText(open), {
          keep: {
            onDiscard: () => {
              shelf.current.delete(operation)
              tellChange()
            },
          },
          more: {
            label: t('panelBringBack'),
            // Gilt nur einmal, auch bei einem Doppelklick, und holt den neuesten Stand
            run: () => {
              const shelved = shelf.current.get(operation)
              if (shelved) show(shelved.state)
            },
          },
        })
        shelf.current.set(operation, { state: open, toastId })
      }
      put(next)
    },
    [put, toast, unshelve, tellChange],
  )

  /** Die Vorgänge, die gerade gespeichert werden, samt ihren Rückfragen */
  const saves = useRef(new Set<string>())
  /** Solange eine Rückfrage offen ist, kann der User noch abbrechen: Nichts gilt als gespeichert */
  const hasQuestion = useRef(false)
  useEffect(() => {
    if (hasQuestion.current === isAsking) return
    hasQuestion.current = isAsking
    tellChange()
  }, [isAsking, tellChange])
  const begun = useCallback(() => {
    const open = current.current
    const shelved = [...shelf.current.values()].map((entry) => entry.state)
    const states = open && isStateBegun(open) ? [open, ...shelved] : shelved
    return states.map((entry) => ({
      operation: entry.operation,
      text: shelvedText(entry),
      isSaving: !hasQuestion.current && saves.current.has(entry.operation),
    }))
  }, [])
  const showShelved = useCallback(
    (operation: string) => {
      const shelved = shelf.current.get(operation)
      if (shelved) show(shelved.state)
    },
    [show],
  )
  const askOtherTab = useOtherTab(begun, showShelved)
  /** Ein neuer Eintrag geht auf: Dazu gehört auch, was in der anderen Lasche angefangen ist */
  const showNew = useCallback(
    (wanted: PanelState) => {
      show(wanted)
      askOtherTab()
    },
    [show, askOtherTab],
  )

  const close = useCallback(() => put(null), [put])
  const [writing, setWriting] = useState<readonly string[]>([])

  /** Der Stand eines Vorgangs, im Feld oder beiseitegelegt, wenn er seit `saving` geändert ist */
  const changedSince = useCallback((operation: string, saving: Draft): PanelState | null => {
    const open = current.current?.operation === operation ? current.current : null
    const state = open ?? shelf.current.get(operation)?.state
    return state && isChangedSince(state.draft, saving) ? state : null
  }, [])

  /**
   * Hat der User seit `saving` weitergeschrieben, wird daraus eine Änderung am gespeicherten
   * Eintrag, im Feld oder beiseitegelegt.
   */
  const carryOn = useCallback(
    (operation: string, saving: Draft, saved: Item): boolean => {
      const state = changedSince(operation, saving)
      if (!state) return false
      const shelved = shelf.current.get(operation)
      const next: PanelState = {
        ...state,
        ...PLAIN,
        tab: state.tab,
        draft: continued(state.draft, saving, saved),
        origin: draftOf(saved),
      }
      if (state === current.current) put(next)
      else if (shelved) {
        shelf.current.set(operation, { ...shelved, state: next })
        tellChange()
      }
      return true
    },
    [put, tellChange, changedSince],
  )

  const write = useCallback(
    async (
      operation: string,
      run: () => Promise<Item | boolean | null>,
      saving?: Draft,
      reopened = async (saved: Item) => saved,
    ) => {
      if (saving && saves.current.has(operation)) return false
      if (saving) saves.current.add(operation)
      tellChange()
      setWriting((all) => [...all, operation])
      try {
        const saved = await run()
        if (!saved) return false
        if (saving && saved !== true && changedSince(operation, saving)) {
          // Das Lesen dauert; bis dahin kann das Feld zu oder die Eingabe zurückgenommen sein
          if (carryOn(operation, saving, await reopened(saved))) return false
        }
        const isOpen = current.current?.operation === operation
        if (isOpen) put(null)
        else unshelve(operation)
        return isOpen
      } finally {
        if (saving) saves.current.delete(operation)
        tellChange()
        setWriting((all) => all.toSpliced(all.indexOf(operation), 1))
      }
    },
    [put, unshelve, changedSince, carryOn, tellChange],
  )
  const isWriting = state !== null && writing.includes(state.operation)
  return { state, show, showNew, change, close, write, isWriting }
}

export function PanelProvider({ children }: { children: ComponentChildren }) {
  const context = useDraftContext()
  const { state, show, showNew, change, close, write, isWriting } = usePanelState()
  const [pickView, setPickView] = useState<PickView>('week')

  const openNew = (type: ItemType, at?: Partial<Times>) =>
    showNew({ ...opened(newDraft(type, context, at)), isStandard: !at })
  const openItem = useCallback(
    (item: Item, tab: PanelTab = 'data') => show({ ...opened(draftOf(item)), tab }),
    [show],
  )
  const setTab = useCallback((tab: PanelTab) => change((open) => ({ ...open, tab })), [change])
  const openBooking = (booking: Booking) =>
    showNew({ ...opened(newDraft('event', context)), booking })
  const setBookingSlots = useCallback(
    (slots: Slot[]) =>
      change((open) => (open.booking ? { ...open, booking: { ...open.booking, slots } } : open)),
    [change],
  )
  const openDuplicate = useCallback(
    (item: Item) => showNew(opened(duplicated(draftOf(item)))),
    [showNew],
  )
  const duplicate = () => {
    if (state) showNew(opened(duplicated(state.draft)))
  }
  const openMail = useCallback(
    ({ draft, finds, chosen }: MailDraft) => {
      if (!draft.mail) return
      // Ohne Fund gilt der Standard: Mit der Art wechselt dann auch die Zeit
      const mail = { finds, chosen, source: draft.mail }
      showNew({ ...opened(draft), isStandard: chosen < 0, mail })
    },
    [showNew],
  )
  const chooseFind = (index: number) =>
    change((open) => {
      const find = open.mail?.finds[index]
      if (!open.mail || !find) return open
      return {
        ...open,
        ...PLAIN,
        draft: withFind(open.draft, find, context),
        mail: { ...open.mail, chosen: index },
      }
    })
  const update = useCallback(
    (step: (draft: Draft) => Draft, keepsStandard = false) =>
      change((open) => ({
        ...open,
        draft: step(open.draft),
        isStandard: open.isStandard && keepsStandard,
      })),
    [change],
  )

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
    isWriting,
    write,
  }
  return <PanelContext.Provider value={api}>{children}</PanelContext.Provider>
}
