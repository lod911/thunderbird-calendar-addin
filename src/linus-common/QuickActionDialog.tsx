// Der kleine Dialog zum Anlegen, Bearbeiten und Kopieren einer Quick Action: Name, Farbe,
// Zielordner, beim Kopieren auch das Konto. Er steht über dem Dialog «Einstellungen» und sagt, was
// fehlt.
import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { useDraggable } from './drag-dialog'
import { FolderIcon } from './FolderIcon'
import { FolderTree } from './FolderTree'
import { fillText, type QuickActionsTexts } from './quick-action-texts'
import {
  cleanQuickActionName,
  folderPlaces,
  type ListedQuickAction,
  namesake,
  nextAccountId,
  type QuickActionAccount,
  type QuickActionChange,
  type QuickActionProblem,
  type QuickActionsState,
  quickActionNameProblem,
  sameFolderIn,
  suggestedColor,
} from './quick-actions'
import { keepTabInside } from './tab-trap'

/** `failed`: Linus-Mail konnte nicht speichern; `noAnswer`: Es antwortet nicht */
export type SaveOutcome = 'saved' | 'failed' | 'noAnswer' | QuickActionProblem

interface QuickActionDialogProps {
  /** Kennung der Quick Action, die bearbeitet wird; ohne sie entsteht eine neue */
  id?: string | undefined
  /** Statt `id`: Kennung der Quick Action, von der eine Kopie entsteht */
  copyOf?: string | undefined
  /** Das Konto beim Öffnen des Dialogs; beim Kopieren das des Originals */
  accountId: string
  /** Ändert sich, während der Dialog offen ist, wenn anderswo etwas geändert wird */
  state: QuickActionsState
  texts: QuickActionsTexts
  /** `name` und `accountName`: für die Meldung, falls der Dialog bis zur Antwort zu ist */
  onSave(change: QuickActionChange, name: string, accountName: string): Promise<SaveOutcome>
  onClose(): void
}

const isFolderProblem = (problem: SaveOutcome | null) =>
  problem === 'folderMissing' || problem === 'folderReadOnly'
const isNameProblem = (problem: SaveOutcome | null) =>
  problem === 'nameMissing' || problem === 'nameTooLong' || problem === 'nameTaken'

export function QuickActionDialog(props: QuickActionDialogProps) {
  const { id, copyOf, state, texts, onSave, onClose } = props
  const isCopy = copyOf !== undefined
  const action = state.actions.find((candidate) => candidate.id === id)
  const source = state.actions.find((candidate) => candidate.id === copyOf)
  // Die Werte beim Öffnen: Gespeichert wird nur, was der User hier ändert
  const [initial] = useState<ListedQuickAction | undefined>(action ?? source)
  // Wird das Original gelöscht, solange der Dialog offen ist, geht die Kopie trotzdem
  const original = isCopy ? (source ?? initial) : undefined
  /** Nur beim Kopieren wählbar */
  const [chosenAccountId, setChosenAccountId] = useState(() =>
    isCopy ? nextAccountId(props.accountId, state.accounts) : props.accountId,
  )
  const [name, setName] = useState(initial?.name ?? '')
  const [color, setColor] = useState(
    () => initial?.color ?? suggestedColor(props.accountId, state.actions),
  )
  /** Hier gewählt; ohne Wahl gilt der Zielordner der Quick Action, auch wenn er neu anders heisst */
  const [picked, setPicked] = useState<{ accountId: string; folderPath: string } | null>(null)
  const [isTried, setIsTried] = useState(false)
  const [outcome, setOutcome] = useState<SaveOutcome | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  /** Wie `isSaving`, gilt aber schon für den zweiten Klick vor dem nächsten Zeichnen */
  const isSent = useRef(false)
  const dialog = useRef<HTMLDialogElement>(null)

  // Mit dem Ordner kann auch die Quick Action in ein anderes Konto gewandert sein
  const accountId = action?.accountId ?? chosenAccountId
  const account = state.accounts.find((candidate) => candidate.id === accountId)
  const folders = account?.folders ?? []
  const places = useMemo(() => folderPlaces(folders), [folders])
  const suggestedPath = useMemo(
    () => (original ? sameFolderIn(accountId, original, state.accounts) : action?.folderPath),
    [original, accountId, state.accounts, action],
  )
  const selected = picked?.accountId === accountId ? picked.folderPath : suggestedPath
  const place = selected === undefined ? undefined : places.get(selected)

  const cleanName = cleanQuickActionName(name)
  const nameProblem = quickActionNameProblem({ id, name, accountId }, state.actions)
  // Was hier nichts zu beanstanden gab, kann Linus-Mail mit dem neusten Stand ablehnen
  const shownNameProblem = nameProblem ?? (isNameProblem(outcome) ? outcome : null)
  const nameText =
    shownNameProblem && (shownNameProblem !== 'nameMissing' || isTried)
      ? fillText(texts.problems[shownNameProblem], cleanName, accountNameOf(account))
      : ''
  const twin = nameProblem ? undefined : namesake({ name, accountId }, state.actions)
  const twinAccount = state.accounts.find((candidate) => candidate.id === twin?.accountId)
  const folderText = folderTextOf()
  const saveText = saveTextOf()

  function titleOf(): string {
    if (isCopy) return texts.dialogCopy
    return id === undefined ? fillText(texts.dialogAdd, accountNameOf(account)) : texts.dialogEdit
  }
  function folderTextOf(): string {
    if (selected === undefined) {
      // Hat das Konto gar keinen Ordner, sagt es schon der Baum
      if (original && account && folders.length > 0) {
        return fillText(texts.folderNotThere, pathOf(original), account.name)
      }
      return isTried ? texts.folderUnset : ''
    }
    if (!place) return texts.problems.folderMissing
    return isFolderProblem(outcome) ? texts.problems[outcome] : ''
  }
  /** Der Zielordner samt den Ordnern darüber, so weit es ihn noch gibt */
  function pathOf({ accountId: owner, folderPath, folderName }: ListedQuickAction): string {
    const folders = state.accounts.find((candidate) => candidate.id === owner)?.folders ?? []
    return folderPlaces(folders).get(folderPath)?.names.join(' / ') ?? folderName
  }
  function saveTextOf(): string {
    if ((id !== undefined && !action) || outcome === 'gone') return texts.problems.gone
    if (!account) return texts.accountGone
    return outcome === 'failed' || outcome === 'noAnswer' ? texts[outcome] : ''
  }

  useLayoutEffect(() => {
    const root = dialog.current
    root?.showModal()
    // Eine Kopie beginnt beim Konto, ausser es braucht zuerst einen anderen Namen. Fehlt sonst der
    // Zielordner, geht es um ihn
    const isLost = action !== undefined && !places.has(action.folderPath)
    const first = isCopy && !nameProblem ? '.qaccount' : isLost ? '.qfind' : '.qname'
    root?.querySelector<HTMLElement>(first)?.focus()
  }, [])
  useDraggable(dialog)

  const save = async () => {
    setIsTried(true)
    if (isSent.current || (id !== undefined && !action) || !account) return
    if (nameProblem) return dialog.current?.querySelector<HTMLElement>('.qname')?.focus()
    if (!place || selected === undefined) {
      return dialog.current?.querySelector<HTMLElement>('.qfind')?.focus()
    }
    const target = { accountId, folderPath: selected }
    const changes = {
      ...(cleanName !== cleanQuickActionName(initial?.name ?? '') && { name: cleanName }),
      ...(color !== initial?.color && { color }),
      ...(selected !== action?.folderPath && { target }),
    }
    if (id !== undefined && Object.keys(changes).length === 0) return onClose()
    isSent.current = true
    // Gesperrt nähme die Kontowahl keine Taste mehr an, auch kein Escape
    const root = dialog.current
    if (document.activeElement === root?.querySelector('.qaccount')) {
      root?.querySelector<HTMLElement>('[data-act="save"]')?.focus()
    }
    setIsSaving(true)
    setOutcome(null)
    const result = await onSave(
      id === undefined
        ? { kind: 'add', draft: { name: cleanName, color, ...target } }
        : { kind: 'edit', id, changes },
      cleanName,
      accountNameOf(account),
    )
    isSent.current = false
    setIsSaving(false)
    if (result !== 'saved') setOutcome(result)
  }

  return (
    <dialog
      class="qad"
      ref={dialog}
      aria-labelledby="quick-action-title"
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onKeyDown={(event) => {
        // Escape und Tab gelten diesem Dialog, nicht den Einstellungen darunter
        event.stopPropagation()
        if (event.key === 'Escape') {
          event.preventDefault()
          onClose()
        }
        keepTabInside(event, dialog.current)
      }}
    >
      <form
        // Was fehlt, sagt der Dialog selbst
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <h2 id="quick-action-title">{titleOf()}</h2>
        {isCopy && (
          <div class="qfl">
            <label for="quick-action-account">{texts.account}</label>
            <select
              id="quick-action-account"
              class="qaccount"
              value={accountId}
              // Eine Ablehnung gilt dem Konto, für das gespeichert wurde
              disabled={isSaving}
              onChange={(event) => {
                setChosenAccountId(event.currentTarget.value)
                setPicked(null)
                // Was Linus-Mail ablehnte, galt dem bisherigen Konto
                setOutcome(null)
              }}
            >
              {!account && (
                <option value={accountId} disabled>
                  {texts.lostAccount}
                </option>
              )}
              {state.accounts.map((each) => (
                <option key={each.id} value={each.id}>
                  {accountLabelOf(each)}
                </option>
              ))}
            </select>
          </div>
        )}
        <div class="qfl">
          <label for="quick-action-name">{texts.name}</label>
          <input
            id="quick-action-name"
            type="text"
            class="qname"
            autocomplete="off"
            value={name}
            aria-required="true"
            aria-invalid={nameText !== ''}
            aria-describedby={nameText ? 'quick-action-name-problem' : undefined}
            onInput={(event) => {
              setName(event.currentTarget.value)
              if (isNameProblem(outcome)) setOutcome(null)
            }}
          />
          {nameText && (
            <p id="quick-action-name-problem" class="err" role="alert">
              {nameText}
            </p>
          )}
          {twin && twinAccount && (
            <p class="hint">{fillText(texts.namesake, cleanName, twinAccount.name)}</p>
          )}
        </div>
        <div class="qfl">
          <label for="quick-action-color">{texts.color}</label>
          <span class="qcol">
            <input
              id="quick-action-color"
              type="color"
              value={color}
              onInput={(event) => setColor(event.currentTarget.value)}
            />
            <FolderIcon color={color} />
          </span>
        </div>
        <div class="qfl">
          <span class="lbl">{fillText(texts.folder, accountNameOf(account))}</span>
          <FolderTree
            // Ein anderes Konto beginnt mit leerer Suche und dem vorgewählten Ordner im Blick
            key={chosenAccountId}
            folders={folders}
            places={places}
            selected={selected}
            label={fillText(texts.folder, accountNameOf(account))}
            problemId={folderText ? 'quick-action-folder-problem' : undefined}
            texts={texts}
            onSelect={(folderPath) => {
              setPicked({ accountId, folderPath })
              if (isFolderProblem(outcome)) setOutcome(null)
            }}
          />
          {place && <p class="hint">{place.names.join(' / ')}</p>}
          {folderText && (
            <p id="quick-action-folder-problem" class="err" role="alert">
              {folderText}
            </p>
          )}
        </div>
        {saveText && (
          <p class="err" role="alert">
            {saveText}
          </p>
        )}
        <div class="qans">
          <button type="button" class="btn" data-act="cancel" onClick={onClose}>
            {texts.cancel}
          </button>
          {/* Nicht `disabled`: Der Knopf verlöre den Fokus */}
          <button
            type="submit"
            class="btn pri"
            data-act="save"
            aria-disabled={isSaving}
            aria-live="polite"
          >
            {isSaving ? texts.saving : texts.save}
          </button>
        </div>
      </form>
    </dialog>
  )
}

const accountNameOf = (account: QuickActionAccount | undefined): string => account?.name ?? '…'

/** Zwei Konten können gleich heissen; oft ist der Name schon die Adresse */
const accountLabelOf = ({ name, address }: QuickActionAccount): string =>
  address && address !== name ? `${name} (${address})` : name
