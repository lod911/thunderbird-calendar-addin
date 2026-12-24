import type { TargetedMouseEvent } from 'preact'
import { useApp } from '../app-context'

/** Link, der im Browser aufgeht statt im Kalender-Tab; auch mit der mittleren Maustaste. */
export function WebLink({
  url,
  label,
  children,
}: {
  url: string
  label?: string
  children: string
}) {
  const { about } = useApp()
  const open = (event: TargetedMouseEvent<HTMLAnchorElement>) => {
    if (event.button === 2) return
    event.preventDefault()
    about.openLink(url)
  }
  return (
    <a href={url} title={url} aria-label={label} onClick={open} onAuxClick={open}>
      {children}
    </a>
  )
}
