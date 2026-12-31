// Das Befehlsmenü (V166 bis V169): Suchfeld, worauf es wirkt, Liste. Bedient wird es mit
// Pfeiltasten, Enter und Escape; der Fokus bleibt im Suchfeld.
import { useEffect, useRef, useState } from 'preact/hooks'
import {
  type Command,
  type CommandPlace,
  type CommandRun,
  type CommandTarget,
  commandGroups,
  commandList,
  commandTargetLabel,
  matchingCommands,
  menuOrder,
  recentKey,
} from '../../core/commands/commands'
import { quickActionCommandList, siblingCommandList } from '../../core/commands/conversation'
import { FolderIcon } from '../../linus-common/FolderIcon'
import { isKeyForText, useMenuChoice } from '../../linus-common/menu-choice'
import { t, useApp } from '../app-context'
import { useDialog } from '../feedback/use-dialog'
import { useDraftContext } from '../panel/panel-context'

interface Props {
  /** Wo das Befehlsmenü steht; ohne Angabe im Kalender-Tab oder im Fenster bei der Mail */
  place?: CommandPlace
  target: CommandTarget
  /** Der gewählte Befehl; ob das Befehlsmenü danach schliesst, entscheidet, wer es zeigt */
  onRun(run: CommandRun): void
  /** Escape oder ein Klick daneben */
  onClose(): void
}

const LIST_ID = 'lk-commands'
const optionId = (index: number) => `lk-command-${index}`

export function CommandMenu({ place = 'calendar', target, onRun, onClose }: Props) {
  const context = useDraftContext()
  const root = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const holdChoice = useRef(() => {})
  const [query, setQuery] = useState('')
  const onDialogKey = useDialog(root, onClose, input)
  const { siblings } = useApp()
  const [others, setOthers] = useState<Command[]>([])
  const [quickActions, setQuickActions] = useState<Command[]>([])
  const [recent, setRecent] = useState<string[]>([])
  // Das Menü steht sofort. Nach kommen die Befehle der anderen Linus-Add-ins (K12.14), die Quick
  // Actions von Linus-Mail, sobald sie geantwortet haben, und was zuletzt verwendet wurde
  useEffect(() => {
    let isOpen = true
    // Aus dem eigenen Speicher, also sofort, und immer zuerst: Danach springt die Auswahl nicht mehr
    const hasRecent = siblings.recentCommands().then(
      (keys) => {
        if (isOpen) setRecent(keys)
      },
      () => {},
    )
    const add = <T,>(asked: Promise<T>, show: (answer: T) => void) =>
      void Promise.all([asked, hasRecent]).then(
        ([answer]) => {
          if (!isOpen) return
          holdChoice.current()
          show(answer)
        },
        () => {},
      )
    add(siblings.commands(), (answers) => setOthers(siblingCommandList(answers)))
    add(siblings.quickActionMenu(), (menu) => setQuickActions(quickActionCommandList(menu)))
    return () => {
      isOpen = false
    }
  }, [siblings])
  const all = commandList(target, context, t, place, [...others, ...quickActions])
  // Ohne Suchwort in Gruppen, mit Suchwort der beste Treffer zuerst
  const groups = query.trim() ? null : commandGroups(all, recent, target, t)
  const list = groups
    ? groups.flatMap((group) => group.commands)
    : matchingCommands(menuOrder(all), query)
  const positions = new Map(list.map((command, position) => [command, position]))
  const choice = useMenuChoice(list, {
    keyOf: (command) => command.id,
    isBlocked: (command) => command.isBlocked === true,
    query,
  })
  holdChoice.current = choice.hold
  const chosen = choice.index

  // Nach dem Tippen steht die Liste wieder am Anfang, beim besten Treffer
  useEffect(() => document.getElementById(LIST_ID)?.scrollTo({ top: 0 }), [query])
  useEffect(() => {
    document.getElementById(optionId(chosen))?.scrollIntoView({ block: 'nearest' })
  }, [chosen, query])

  const run = (command: Command | undefined) => {
    if (!command || command.isBlocked) return
    const key = recentKey(command)
    if (key) siblings.rememberCommand(key)
    onRun(command.run)
  }
  const line = (command: Command) => {
    const position = positions.get(command) ?? 0
    return (
      <div
        key={command.id}
        class={command.color ? 'opt qa' : 'opt'}
        id={optionId(position)}
        role="option"
        tabIndex={-1}
        aria-selected={position === chosen}
        aria-disabled={command.isBlocked}
        data-command={command.id}
        title={command.title}
        {...choice.rowEvents(() => run(command))}
      >
        {command.color ? (
          <>
            <FolderIcon color={command.color} />
            <span class="qn">{command.label}</span>
          </>
        ) : (
          command.label
        )}
        <span>{command.hint}</span>
      </div>
    )
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (isKeyForText(event)) return
    const go = (delta: number) => {
      event.preventDefault()
      choice.step(delta, true)
    }
    if (event.key === 'ArrowDown') return go(1)
    if (event.key === 'ArrowUp') return go(-1)
    if (event.key === 'Enter') {
      event.preventDefault()
      // Ohne gewählte Zeile tut Enter nichts
      return run(list[chosen])
    }
    // Es gibt nur das Suchfeld: Tab bleibt dort
    if (event.key === 'Tab') return event.preventDefault()
    onDialogKey(event)
  }

  return (
    <div
      class="scrim"
      role="presentation"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        class="pal"
        role="dialog"
        aria-modal="true"
        aria-label={t('commandsTitle')}
        ref={root}
        onKeyDown={onKeyDown}
      >
        <input
          ref={input}
          class="q"
          type="text"
          role="combobox"
          aria-expanded={list.length > 0}
          aria-controls={LIST_ID}
          aria-activedescendant={chosen >= 0 ? optionId(chosen) : undefined}
          aria-label={t('commandsSearch')}
          placeholder={t('commandsSearch')}
          autocomplete="off"
          spellcheck={false}
          value={query}
          onInput={(event) => {
            setQuery(event.currentTarget.value)
            choice.reset()
          }}
        />
        <div class="cx">{commandTargetLabel(target, t)}</div>
        <div class="list" id={LIST_ID} role="listbox" aria-label={t('commandsTitle')}>
          {groups
            ? groups.flatMap((group) => [
                <div key={`grp ${group.kind} ${group.title}`} class="grp" role="presentation">
                  {group.title}
                </div>,
                ...group.commands.map(line),
              ])
            : list.map(line)}
        </div>
        {list.length === 0 && (
          <p class="none" role="status">
            {t('commandsEmpty')}
          </p>
        )}
      </div>
    </div>
  )
}
