// Eine Beschreibung nur zum Lesen: formatiert, aber ohne aktive Inhalte (V35, V143).
import { useApp } from '../app-context'
import { safeHtml } from './description-dom'

/** Ein Link geht im Browser auf (nur https, V127); der Kalender-Tab bleibt, wo er ist */
export function useLinkOpener(): (event: MouseEvent) => void {
  const { about } = useApp()
  return (event) => {
    const link = event.target instanceof Element ? event.target.closest('a[href]') : null
    if (!link) return
    event.preventDefault()
    about.openLink(link.getAttribute('href') ?? '')
  }
}

export function NoteView({ html, part }: { html: string; part: string }) {
  const open = useLinkOpener()
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: Der Klick gilt nur Links, die selbst Tasten kennen
    // biome-ignore lint/a11y/noStaticElementInteractions: wie oben
    <div
      class="nt note rich"
      data-part={part}
      onClick={open}
      onAuxClick={open}
      // safeHtml lässt nur Harmloses durch
      dangerouslySetInnerHTML={{ __html: safeHtml(html) }}
    />
  )
}
