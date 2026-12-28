// Meldung unten in der Mitte: was geschehen ist, auf Wunsch mit «Rückgängig».
import { t } from '../app-context'
import { Icon } from '../icons'

export interface ToastAction {
  label: string
  run(): void
}

export interface ToastState {
  id: number
  message: string
  /** Fehler bleiben stehen, bis der User sie schliesst */
  isError: boolean
  undo?: (() => void) | undefined
  more?: ToastAction | undefined
  list?: ToastList | undefined
}

/** Was unter der Meldung steht, eine Zeile je Eintrag */
export interface ToastList {
  title: string
  lines: string[]
}

interface Props {
  toast: ToastState
  onUndo(): void
  onMore(): void
  onClose(): void
}

export function ToastView({ toast, onUndo, onMore, onClose }: Props) {
  return (
    <div class={`toast${toast.isError ? ' bad' : ''}`} role={toast.isError ? 'alert' : 'status'}>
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
      {toast.undo && (
        <button type="button" data-act="undo" onClick={onUndo}>
          {t('toastUndo')}
        </button>
      )}
      {toast.more && (
        <button type="button" data-act="more" onClick={onMore}>
          {toast.more.label}
        </button>
      )}
      {toast.isError && (
        <button
          type="button"
          class="x"
          aria-label={t('toastClose')}
          title={t('toastClose')}
          onClick={onClose}
        >
          <Icon name="x" />
        </button>
      )}
    </div>
  )
}
