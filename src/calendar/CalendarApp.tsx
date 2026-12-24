import { useState } from 'preact/hooks'
import type { MeasurementSource } from '../core/measurement/measurement'
import { AREAS, type Area } from '../core/settings/settings'
import { getMessage } from '../platform/i18n'
import { Measurement } from './Measurement'

const AREA_LABELS: Record<Area, string> = {
  plan: 'areaPlan',
  findTime: 'areaFindTime',
  today: 'areaToday',
}

interface Props {
  startArea: Area
  source: MeasurementSource
}

export function CalendarApp({ startArea, source }: Props) {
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
        <Measurement source={source} />
      </main>
    </>
  )
}
