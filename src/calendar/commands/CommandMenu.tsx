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
import { siblingCommandList } from '../../core/commands/conversation'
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
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const onDialogKey = useDialog(root, onClose, input)
  const { siblings } = useApp()
  // Die Befehle der anderen Linus-Add-ins (K12.14) kommen nach, sobald sie geantwortet haben
  const [others, setOthers] = useState<Command[]>([])
  useEffect(() => {
    let isOpen = true
    void siblings.commands().then(
      (answers) => isOpen && setOthers(siblingCommandList(answers)),
      () => {},
    )
    return () => {
      isOpen = false
    }
  }, [siblings])
  // Was zuletzt verwendet wurde, kommt aus dem Speicher nach
  const [recent, setRecent] = useState<string[]>([])
  useEffect(() => {
    let isOpen = true
    void siblings.recentCommands().then(
      (keys) => isOpen && setRecent(keys),
      () => {},
    )
    return () => {
      isOpen = false
    }
  }, [siblings])
  const all = commandList(target, context, t, place, others)
  // Ohne Suchwort in Gruppen, mit Suchwort der beste Treffer zuerst
  const groups = query.trim() ? null : commandGroups(all, recent, target, t)
  const list = groups
    ? groups.flatMap((group) => group.commands)
    : matchingCommands(menuOrder(all), query)
  const positions = new Map(list.map((command, position) => [command, position]))
  const chosen = Math.min(index, list.length - 1)

  useEffect(() => {
    document.getElementById(optionId(chosen))?.scrollIntoView({ block: 'nearest' })
  }, [chosen])

  const run = (command: Command | undefined) => {
    if (!command) return
    const key = recentKey(command)
    if (key) siblings.rememberCommand(key)
    onRun(command.run)
  }
  const line = (command: Command) => {
    const position = positions.get(command) ?? 0
    return (
      // biome-ignore lint/a11y/useKeyWithClickEvents: Die Tasten nimmt das Suchfeld
      <div
        key={command.id}
        class="opt"
        id={optionId(position)}
        role="option"
        tabIndex={-1}
        aria-selected={position === chosen}
        data-command={command.id}
        title={command.title}
        onPointerMove={() => setIndex(position)}
        onClick={() => run(command)}
      >
        {command.label}
        <span>{command.hint}</span>
      </div>
    )
  }

  const onKeyDown = (event: KeyboardEvent) => {
    const go = (to: number) => {
      event.preventDefault()
      if (list.length > 0) setIndex((to + list.length) % list.length)
    }
    if (event.key === 'ArrowDown') return go(chosen + 1)
    if (event.key === 'ArrowUp') return go(chosen - 1)
    if (event.key === 'Enter') {
      event.preventDefault()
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
          aria-activedescendant={list.length > 0 ? optionId(chosen) : undefined}
          aria-label={t('commandsSearch')}
          placeholder={t('commandsSearch')}
          autocomplete="off"
          spellcheck={false}
          value={query}
          onInput={(event) => {
            setQuery(event.currentTarget.value)
            setIndex(0)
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
