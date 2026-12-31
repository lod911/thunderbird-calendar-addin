// Meldungen unten in der Mitte: was geschehen ist, auf Wunsch mit «Rückgängig». Die neueste steht
// zuoberst.
import { useEffect } from 'preact/hooks'
import { inkOn, keptColor as validKeptColor } from '../../core/color/ink'
import { t } from '../app-context'
import { Icon } from '../icons'

export interface ToastAction {
  label: string
  run(): void
}

/** Eine bleibende Meldung: Sie steht, bis der User sie erledigt oder der Aufrufer sie entfernt */
export interface ToastKeep {
  /** Der User hat sie mit × verworfen */
  onDiscard(): void
  /** Was × tut, wenn «Meldung schliessen» nicht genügt */
  closeLabel?: string
}

export interface ToastState {
  id: number
  message: string
  /** Wovon sie handelt (core/feedback/about) */
  about: string[]
  /** Fehler bleiben stehen, bis der User sie schliesst oder sich ihr Vorgang erledigt */
  isError: boolean
  undo?: (() => void) | undefined
  more?: ToastAction | undefined
  list?: ToastList | undefined
  keep?: ToastKeep | undefined
  /** Ihr Wortlaut wird laufend nachgeführt: Was sich ändert, wird nicht vorgelesen */
  isQuiet?: boolean
}

/** Was unter der Meldung steht, eine Zeile je Eintrag */
export interface ToastList {
  title: string
  lines: string[]
}

interface StackProps {
  /** Die neueste zuerst */
  toasts: ToastState[]
  /** So lange steht eine gewöhnliche Meldung */
  seconds: number
  /** Farbe der bleibenden Meldungen (`#rrggbb`); `null`: die Vorgabe */
  keptColor: string | null
  onDismiss(id: number): void
}

export function ToastStack({ toasts, seconds, keptColor, onDismiss }: StackProps) {
  if (toasts.length === 0) return null
  const color = validKeptColor(keptColor)
  return (
    <div class="toasts" style={{ '--toast-kept': color, '--toast-kept-ink': inkOn(color) }}>
      {toasts.map((toast) => (
        <ToastView key={toast.id} toast={toast} seconds={seconds} onDismiss={onDismiss} />
      ))}
    </div>
  )
}

interface Props {
  toast: ToastState
  seconds: number
  onDismiss(id: number): void
}

function ToastView({ toast, seconds, onDismiss }: Props) {
  const { id, undo, more, list, keep, isError } = toast
  const closeLabel = keep?.closeLabel ?? t('toastClose')
  // Jede Meldung hat ihre eigene Frist; wird sie ergänzt, beginnt diese von vorn. Verliert sie nur
  // «Rückgängig», läuft die Frist weiter.
  useEffect(() => {
    if (isError || keep) return
    const timer = setTimeout(() => onDismiss(id), seconds * 1000)
    return () => clearTimeout(timer)
  }, [id, more, list, keep, isError, seconds, onDismiss])

  const closeAnd = (run?: () => void) => () => {
    onDismiss(toast.id)
    run?.()
  }
  return (
    <div
      class={`toast${isError ? ' bad' : ''}${keep ? ' kept' : ''}`}
      role={isError ? 'alert' : 'status'}
      aria-live={toast.isQuiet ? 'off' : undefined}
    >
      <div>
        <span class="msg">{toast.message}</span>
        {toast.list && (
          <div class="tl">
            {toast.list.title}
            <ul>
              {toast.list.lines.map((line, index) => (
                <li key={index}>{line}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
      {undo && (
        <button type="button" data-act="undo" onClick={closeAnd(undo)}>
          {t('toastUndo')}
        </button>
      )}
      {more && (
        <button type="button" data-act="more" onClick={closeAnd(() => more.run())}>
          {more.label}
        </button>
      )}
      {(isError || keep) && (
        <button
          type="button"
          class="x"
          aria-label={closeLabel}
          title={closeLabel}
          onClick={closeAnd(() => keep?.onDiscard())}
        >
          <Icon name="x" />
        </button>
      )}
    </div>
  )
}
