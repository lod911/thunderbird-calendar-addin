// Der Eintrag «Quick Actions» im Dialog «Einstellungen»: je Konto eine Liste, Anlegen, Bearbeiten
// und Kopieren in einem kleinen Dialog, Löschen sofort und mit «Rückgängig».
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { FolderIcon } from './FolderIcon'
import { QuickActionDialog, type SaveOutcome } from './QuickActionDialog'
import { fillText, type QuickActionsTexts } from './quick-action-texts'
import {
  folderPlaces,
  type ListedQuickAction,
  type QuickActionAccount,
  type QuickActionChange,
  type QuickActionsAccess,
  type QuickActionsAnswer,
  type QuickActionsState,
} from './quick-actions'

interface QuickActionsSectionProps {
  access: QuickActionsAccess
  texts: QuickActionsTexts
}

interface Removed {
  action: ListedQuickAction
  /** Ihr Platz in der ganzen Liste */
  at: number
}

/** Der offene Dialog; ohne Kennung legt er eine neue an, mit `copyOf` als Kopie von dieser */
interface Editing {
  accountId: string
  id?: string
  copyOf?: string
}

const editButton = (id: string) => `[data-edit="${CSS.escape(id)}"]`
const copyButton = (id: string) => `[data-copy="${CSS.escape(id)}"]`
const addButton = (accountId: string) => `[data-add="${CSS.escape(accountId)}"]`

/** Ersatz für `onChanged`: Wer anderswo etwas geändert hat, kehrt danach hierher zurück */
function onReturn(refresh: () => void): () => void {
  const refreshIfVisible = () => {
    if (document.visibilityState === 'visible') refresh()
  }
  window.addEventListener('focus', refreshIfVisible)
  document.addEventListener('visibilitychange', refreshIfVisible)
  return () => {
    window.removeEventListener('focus', refreshIfVisible)
    document.removeEventListener('visibilitychange', refreshIfVisible)
  }
}

export function QuickActionsSection({ access, texts }: QuickActionsSectionProps) {
  const [state, setState] = useState<QuickActionsState | 'loading' | 'failed'>('loading')
  const [editing, setEditing] = useState<Editing | null>(null)
  /** Wie `editing`, sofort nachgeführt: Eine späte Antwort erkennt daran, ob ihr Dialog noch offen ist */
  const shown = useRef<Editing | null>(null)
  /** Was sich zurückholen lässt, das Jüngste zuletzt */
  const [removed, setRemoved] = useState<Removed[]>([])
  /** Je Kennung: Löschen ohne Antwort; vielleicht hat Linus-Mail trotzdem gelöscht */
  const unsure = useRef(new Map<string, Removed>())
  /** Kennungen, deren Löschen noch auf Linus-Mail wartet */
  const removing = useRef(new Set<string>())
  const [problem, setProblem] = useState('')
  const root = useRef<HTMLDivElement>(null)
  /** Zählt die Fragen: Eine spät eingetroffene Antwort überschreibt keinen neueren Stand */
  const asked = useRef(0)
  /** Wohin der Fokus nach dem nächsten Zeichnen soll; der bisherige Knopf ist dann weg */
  const [focusNext, setFocusNext] = useState<{ selector: string } | null>(null)
  /** Was in diesem Abschnitt zuletzt den Fokus hatte */
  const lastFocused = useRef<Element | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    let isCurrent = true
    const refresh = () => {
      asked.current += 1
      const turn = asked.current
      const take = (found: QuickActionsState | null) => {
        if (!isCurrent || turn !== asked.current) return
        // Was schon zu sehen ist, bleibt stehen
        setState((known) => found ?? (known === 'loading' ? 'failed' : known))
      }
      access.load().then(take, (error: unknown) => {
        console.error('[Linus] Quick Actions nicht geladen', error)
        take(null)
      })
    }
    refresh()
    const stop = access.onChanged ? access.onChanged(refresh) : onReturn(refresh)
    return () => {
      isCurrent = false
      stop()
    }
  }, [access])

  useEffect(() => {
    if (!focusNext || editing) return
    const target = root.current?.querySelector<HTMLElement>(focusNext.selector)
    ;(target ?? heading.current)?.focus()
  }, [focusNext, editing])

  // Nach jedem Zeichnen: Hat ein anderes Fenster gelöscht, was den Fokus hatte, läge er ausserhalb
  // des Dialogs, und weder Escape noch der Kreis von Tab gälten
  useEffect(() => {
    if (lastFocused.current?.isConnected !== false) return
    if (document.activeElement === document.body) heading.current?.focus()
  })

  const change = async (
    wanted: QuickActionChange,
  ): Promise<QuickActionsAnswer | 'failed' | 'noAnswer'> => {
    try {
      const answer = await access.change(wanted)
      if (!answer) return 'noAnswer'
      asked.current += 1
      setState(answer.state)
      return answer
    } catch (error) {
      console.error('[Linus] Quick Actions nicht geändert', error)
      return 'failed'
    }
  }

  if (state === 'loading') return <p class="hint">{texts.loading}</p>
  if (state === 'failed') return <p class="hint">{texts.loadFailed}</p>

  const show = (next: Editing | null) => {
    shown.current = next
    setEditing(next)
  }
  const save = async (
    wanted: QuickActionChange,
    name: string,
    accountName: string,
  ): Promise<SaveOutcome> => {
    const asking = shown.current
    const answer = await change(wanted)
    const isOpen = shown.current === asking
    const { problem: refusal, id } = typeof answer === 'string' ? { problem: answer } : answer
    if (refusal) {
      const text =
        refusal === 'failed' || refusal === 'noAnswer' ? texts[refusal] : texts.problems[refusal]
      // Abgebrochen, bevor die Antwort kam: Der Dialog kann es nicht mehr sagen
      if (!isOpen) setProblem(fillText(text, name, accountName))
      return refusal
    }
    if (isOpen) {
      if (id !== undefined) setFocusNext({ selector: editButton(id) })
      setProblem('')
      show(null)
    }
    return 'saved'
  }
  const closeDialog = () => {
    // Zurück zum Knopf, der ihn geöffnet hat
    if (editing) {
      const { accountId, id, copyOf } = editing
      if (copyOf !== undefined) setFocusNext({ selector: copyButton(copyOf) })
      else setFocusNext({ selector: id === undefined ? addButton(accountId) : editButton(id) })
    }
    show(null)
  }
  const remove = async (action: ListedQuickAction) => {
    const { id } = action
    // Ein zweiter Klick käme bei Linus-Mail erst an, wenn der erste schon gelöscht hat
    if (removing.current.has(id)) return
    removing.current.add(id)
    const entry = { action, at: state.actions.findIndex((each) => each.id === id) }
    const answer = await change({ kind: 'remove', id })
    removing.current.delete(id)
    if (answer === 'noAnswer' && !unsure.current.has(id)) unsure.current.set(id, entry)
    if (typeof answer === 'string') return setProblem(texts[answer])
    // Schon gelöscht: Ging hier nur die Antwort verloren, steht «Rückgängig» sonst nirgends; hat es
    // ein anderes Fenster getan, steht es dort
    const earlier = answer.problem === 'gone' ? unsure.current.get(id) : undefined
    unsure.current.delete(id)
    if (answer.problem && !earlier) return setProblem(texts.problems[answer.problem])
    setProblem('')
    setFocusNext({ selector: '[data-act="undo"]' })
    setRemoved((known) => [...known, earlier ?? entry])
  }
  const undo = async ({ action: { folderName: _, ...action }, at }: Removed) => {
    const answer = await change({ kind: 'restore', action, at })
    if (typeof answer === 'string') return setProblem(texts[answer])
    if (answer.problem) {
      const text = answer.problem === 'nameTaken' ? texts.undoTaken : texts.problems[answer.problem]
      return setProblem(fillText(text, action.name))
    }
    setProblem('')
    setFocusNext({ selector: editButton(action.id) })
    setRemoved((known) => known.filter((entry) => entry.action.id !== action.id))
  }

  const last = removed.at(-1)
  const known = new Set(state.accounts.map(({ id }) => id))
  const lost = state.actions.filter(({ accountId }) => !known.has(accountId))
  const open = (next: Editing) => {
    setFocusNext(null)
    show(next)
  }
  return (
    <div
      class="qas"
      ref={root}
      onFocusIn={(event) => {
        lastFocused.current = event.target as Element
      }}
    >
      <h3 ref={heading} tabIndex={-1}>
        {texts.section}
      </h3>
      <p class="hint">{texts.intro}</p>
      <div class={last ? 'qflash' : undefined}>
        <span role="status">{last && fillText(texts.removed, last.action.name)}</span>
        {last && (
          <button type="button" class="btn" data-act="undo" onClick={() => void undo(last)}>
            {texts.undo}
          </button>
        )}
      </div>
      {problem && (
        <p class="err" role="alert">
          {problem}
        </p>
      )}
      {state.accounts.map((account) => (
        <AccountList
          key={account.id}
          account={account}
          actions={state.actions.filter(({ accountId }) => accountId === account.id)}
          texts={texts}
          onAdd={() => open({ accountId: account.id })}
          onEdit={(id) => open({ accountId: account.id, id })}
          onCopy={(copyOf) => open({ accountId: account.id, copyOf })}
          onRemove={(action) => void remove(action)}
        />
      ))}
      {state.accounts.length === 0 && <p class="hint">{texts.noAccounts}</p>}
      {lost.length > 0 && (
        <section class="qacc" aria-label={texts.lostAccount}>
          <div class="qach">
            <h4>{texts.lostAccount}</h4>
          </div>
          {lost.map((action) => (
            <ActionRow
              key={action.id}
              action={action}
              warning={texts.lostAccountHint}
              texts={texts}
              onRemove={() => void remove(action)}
            />
          ))}
        </section>
      )}
      <p class="hint how">{texts.howTo}</p>
      {editing && (
        <QuickActionDialog
          id={editing.id}
          copyOf={editing.copyOf}
          accountId={editing.accountId}
          state={state}
          texts={texts}
          onSave={save}
          onClose={closeDialog}
        />
      )}
    </div>
  )
}

interface AccountListProps {
  account: QuickActionAccount
  actions: ListedQuickAction[]
  texts: QuickActionsTexts
  onAdd(): void
  onEdit(id: string): void
  onCopy(id: string): void
  onRemove(action: ListedQuickAction): void
}

function AccountList(props: AccountListProps) {
  const { account, actions, texts, onAdd, onEdit, onCopy, onRemove } = props
  const places = useMemo(() => folderPlaces(account.folders), [account.folders])
  return (
    <section class="qacc" aria-label={account.name} data-account={account.id}>
      <div class="qach">
        <h4>{account.name}</h4>
        {account.address && <span class="hint">{account.address}</span>}
        <button
          type="button"
          class="btn"
          data-add={account.id}
          aria-label={fillText(texts.addTo, account.name)}
          onClick={onAdd}
        >
          {texts.add}
        </button>
      </div>
      {actions.map((action) => {
        const place = places.get(action.folderPath)
        return (
          <ActionRow
            key={action.id}
            action={action}
            texts={texts}
            {...(place
              ? { place: place.names.join(' / ') }
              : { warning: fillText(texts.folderGone, action.folderName) })}
            onEdit={() => onEdit(action.id)}
            onCopy={() => onCopy(action.id)}
            onRemove={() => onRemove(action)}
          />
        )
      })}
      {actions.length === 0 && <p class="none">{texts.empty}</p>}
    </section>
  )
}

interface ActionRowProps {
  action: ListedQuickAction
  /** Wo der Zielordner liegt */
  place?: string
  /** Statt des Zielordners: warum der Knopf gesperrt ist */
  warning?: string
  texts: QuickActionsTexts
  /** `onEdit` und `onCopy` fehlen, wenn es das Konto nicht mehr gibt */
  onEdit?(): void
  onCopy?(): void
  onRemove(): void
}

function ActionRow({ action, place, warning, texts, onEdit, onCopy, onRemove }: ActionRowProps) {
  const isLost = warning !== undefined
  return (
    <div class={isLost ? 'qa miss' : 'qa'} data-action={action.id}>
      <FolderIcon color={action.color} />
      <div class="t">
        <div title={action.name}>{action.name}</div>
        <div class="sub" title={warning ?? place}>
          {warning ?? place}
        </div>
      </div>
      {onEdit && (
        <button
          type="button"
          class="btn"
          data-edit={action.id}
          aria-label={fillText(isLost ? texts.chooseFolderFor : texts.editOf, action.name)}
          onClick={onEdit}
        >
          {isLost ? texts.chooseFolder : texts.edit}
        </button>
      )}
      {onCopy && (
        <button
          type="button"
          class="btn"
          data-copy={action.id}
          aria-label={fillText(texts.copyOf, action.name)}
          onClick={onCopy}
        >
          {texts.copy}
        </button>
      )}
      <button
        type="button"
        class="btn"
        data-remove={action.id}
        aria-label={fillText(texts.removeOf, action.name)}
        onClick={onRemove}
      >
        {texts.remove}
      </button>
    </div>
  )
}
