// Zwei ruhige Hinweise oben im Kalender-Tab: Die Übernahme von Thunderbirds Kalender ist an
// dieser Version von Thunderbird gescheitert (V81), oder sie gilt zum ersten Mal (V182).
import { useState } from 'preact/hooks'
import { takeoverProblem } from '../core/takeover/state'
import { t, useApp } from './app-context'

export function TakeoverNotes() {
  const { takeover, settings, updateSettings } = useApp()
  const [isDetailed, setDetailed] = useState(false)
  // Wer das Alte selbst wieder einblendet, hat nichts zu erfahren
  const problem = settings.showOld ? null : takeoverProblem(takeover, t)
  if (problem && takeover) {
    return (
      <div class="tnote warn" data-note="takeover-failed" role="status">
        <div class="nrow">
          <span class="msg">{problem}</span>
          <button
            type="button"
            class="btn"
            data-act="details"
            aria-expanded={isDetailed}
            aria-controls="takeover-missing"
            onClick={() => setDetailed(!isDetailed)}
          >
            {t('takeoverDetails')}
          </button>
        </div>
        {isDetailed && (
          <div id="takeover-missing" class="ndet">
            <span class="lead">{t('takeoverMissing')}</span>
            <ul>
              {takeover.missing.map((name) => (
                <li key={name}>{name}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    )
  }
  if (!takeover?.isTakenOver || settings.takeoverNoticed) return null
  return (
    <div class="tnote" data-note="takeover-first" role="status">
      <div class="nrow">
        <span class="msg">{t('takeoverFirst')}</span>
        <button
          type="button"
          class="btn"
          data-act="noticed"
          onClick={() => updateSettings({ takeoverNoticed: true })}
        >
          {t('takeoverNoticed')}
        </button>
      </div>
    </div>
  )
}
