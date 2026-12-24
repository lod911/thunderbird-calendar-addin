import { useState } from 'preact/hooks'
import { AREAS, type Area } from '../core/settings/settings'
import { getMessage } from '../platform/i18n'

const AREA_LABELS: Record<Area, string> = {
  plan: 'areaPlan',
  findTime: 'areaFindTime',
  today: 'areaToday',
}

export function CalendarApp({ startArea }: { startArea: Area }) {
  const [area, setArea] = useState(startArea)
  return (
    <>
      <header class="toolbar">
        {/* biome-ignore lint/a11y/useSemanticElements: Knopfgruppe, kein Formular */}
        <div class="segmented" role="group" aria-label={getMessage('areaGroupLabel')}>
          {AREAS.map((candidate) => (
            <button
              key={candidate}
              type="button"
              aria-pressed={candidate === area}
              onClick={() => setArea(candidate)}
            >
              {getMessage(AREA_LABELS[candidate])}
            </button>
          ))}
        </div>
      </header>
      <main class="area" data-area={area}>
        <h1>{getMessage(AREA_LABELS[area])}</h1>
        <p class="muted">{getMessage('areaEmpty')}</p>
      </main>
    </>
  )
}
