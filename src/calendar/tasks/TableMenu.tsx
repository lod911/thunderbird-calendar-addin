// Die Menüs der Tabelle: am Zahnrad und an jeder Spalte. Zeilen können ein Häkchen tragen und
// gesperrt sein.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { Icon } from '../icons'

export interface MenuLine {
  id: string
  label: string
  /** `true` und `false`: Die Zeile ist eine Wahl und zeigt, ob sie gilt */
  isChecked?: boolean
  isDisabled?: boolean
  run(): void
}

/** Eine Gruppe von Zeilen; zwischen zwei Gruppen steht ein Strich */
export type MenuGroup = MenuLine[]

interface Props {
  title: string
  groups: MenuGroup[]
  /** Die Stelle, an der das Menü hängt: seine linke obere Ecke */
  x: number
  y: number
  /** @param keepsFocus Der Fokus geht zurück an den Knopf, der das Menü öffnete */
  onClose(keepsFocus: boolean): void
}

const EDGE = 4
const LINES = '[role^="menuitem"]:not(:disabled)'

export function TableMenu({ title, groups, x, y, onClose }: Props) {
  const root = useRef<HTMLDivElement>(null)
  const [place, setPlace] = useState({ left: x, top: y })
  const close = useRef(onClose)
  close.current = onClose

  // Das Menü bleibt im Fenster; die erste wählbare Zeile hat den Fokus
  useLayoutEffect(() => {
    const box = root.current
    if (!box) return
    setPlace({
      left: Math.max(EDGE, Math.min(x, window.innerWidth - box.offsetWidth - EDGE)),
      top: Math.max(EDGE, Math.min(y, window.innerHeight - box.offsetHeight - EDGE)),
    })
    box.querySelector<HTMLElement>(LINES)?.focus()
  }, [x, y])

  useEffect(() => {
    const outside = (event: Event) => {
      if (!(event.target instanceof Node && root.current?.contains(event.target))) {
        close.current(false)
      }
    }
    const away = () => close.current(false)
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('wheel', outside, true)
    window.addEventListener('blur', away)
    window.addEventListener('resize', away)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('wheel', outside, true)
      window.removeEventListener('blur', away)
      window.removeEventListener('resize', away)
    }
  }, [])

  const onKeyDown = (event: KeyboardEvent) => {
    const lines = [...(root.current?.querySelectorAll<HTMLElement>(LINES) ?? [])]
    const index = lines.indexOf(document.activeElement as HTMLElement)
    const go = (to: number) => {
      event.preventDefault()
      lines[(to + lines.length) % lines.length]?.focus()
    }
    if (event.key === 'ArrowDown') go(index + 1)
    else if (event.key === 'ArrowUp') go(index - 1)
    else if (event.key === 'Home') go(0)
    else if (event.key === 'End') go(lines.length - 1)
    else if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault()
      event.stopPropagation()
      onClose(true)
    }
  }

  return (
    <div
      ref={root}
      class="ctx tmenu"
      role="menu"
      aria-label={title}
      style={{ left: `${place.left}px`, top: `${place.top}px` }}
      onKeyDown={onKeyDown}
      onContextMenu={(event) => event.preventDefault()}
    >
      {groups
        .filter((group) => group.length > 0)
        .map((group, index) => (
          <div key={group[0]?.id} role="none">
            {index > 0 && <hr />}
            {group.map((line) => {
              const run = () => {
                onClose(true)
                line.run()
              }
              return line.isChecked === undefined ? (
                <button
                  key={line.id}
                  type="button"
                  role="menuitem"
                  data-cmd={line.id}
                  disabled={line.isDisabled}
                  onClick={run}
                >
                  <span class="ck" />
                  {line.label}
                </button>
              ) : (
                <button
                  key={line.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={line.isChecked}
                  data-cmd={line.id}
                  disabled={line.isDisabled}
                  onClick={run}
                >
                  <span class="ck">{line.isChecked && <Icon name="check" />}</span>
                  {line.label}
                </button>
              )
            })}
          </div>
        ))}
    </div>
  )
}
