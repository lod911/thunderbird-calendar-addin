// Ein Menü an einer Stelle des Fensters: am Eintrag (V36) und bei «Kalender einrichten …» (V177).
import { Fragment } from 'preact'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import type { IconName } from '../icon-paths'
import { Icon } from '../icons'

export interface PopEntry<C> {
  command: C
  label: string
  icon: IconName
}

export interface PopGroup<C> {
  label?: string
  entries: PopEntry<C>[]
}

interface Props<C> {
  title: string
  groups: PopGroup<C>[]
  x: number
  y: number
  /** @param keepsFocus Der Fokus geht zurück an die Stelle, an der das Menü hängt */
  onClose(keepsFocus: boolean): void
  onRun(command: C): void
  /** Was die Zeile über ihren Befehl hinaus kennzeichnet, etwa der Kalender */
  attrs?(command: C): Record<string, string>
}

const EDGE = 4

export function PopMenu<C extends { id: string }>({
  title,
  groups,
  x,
  y,
  onClose,
  onRun,
  attrs,
}: Props<C>) {
  const root = useRef<HTMLDivElement>(null)
  const [place, setPlace] = useState({ left: x, top: y })
  const close = useRef(onClose)
  close.current = onClose

  // Das Menü bleibt im Fenster; der erste Befehl hat den Fokus
  useLayoutEffect(() => {
    const box = root.current
    if (!box) return
    setPlace({
      left: Math.max(EDGE, Math.min(x, window.innerWidth - box.offsetWidth - EDGE)),
      top: Math.max(EDGE, Math.min(y, window.innerHeight - box.offsetHeight - EDGE)),
    })
    box.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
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
    const lines = [...(root.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]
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
      class="ctx"
      role="menu"
      aria-label={title}
      style={{ left: `${place.left}px`, top: `${place.top}px` }}
      onKeyDown={onKeyDown}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div class="lb">{title}</div>
      {groups.map((group, index) => (
        // Zwei Gruppen dürfen gleich heissen, darum zählt die Stelle
        <Fragment key={index}>
          {index > 0 && <hr />}
          {group.label && <div class="lb">{group.label}</div>}
          {group.entries.map((entry) => (
            <button
              key={entry.label}
              type="button"
              role="menuitem"
              data-cmd={entry.command.id}
              {...attrs?.(entry.command)}
              onClick={() => {
                onClose(true)
                onRun(entry.command)
              }}
            >
              <Icon name={entry.icon} />
              {entry.label}
            </button>
          ))}
        </Fragment>
      ))}
    </div>
  )
}
