import { useState } from 'preact/hooks'
import {
  type MeasurementRow,
  type MeasurementSource,
  measureCalendars,
} from '../core/measurement/measurement'
import { addDays, startOfWeek } from '../core/time/week'
import { getMessage } from '../platform/i18n'

type State =
  | { status: 'idle' | 'running' }
  | { status: 'done'; rows: MeasurementRow[] }
  | { status: 'failed'; detail: string }

/** Nur in der Testfassung: Lesezeit der laufenden Woche je Kalender */
export function Measurement({ source }: { source: MeasurementSource }) {
  const [state, setState] = useState<State>({ status: 'idle' })

  const run = async () => {
    setState({ status: 'running' })
    const startMs = startOfWeek(Date.now())
    try {
      const rows = await measureCalendars(source, startMs, addDays(startMs, 7))
      setState({ status: 'done', rows })
    } catch (error) {
      setState({ status: 'failed', detail: error instanceof Error ? error.message : String(error) })
    }
  }

  return (
    <section class="measurement" aria-labelledby="measurement-title">
      <h2 id="measurement-title">{getMessage('measurementTitle')}</h2>
      <p class="muted">{getMessage('measurementHint')}</p>
      <button type="button" disabled={state.status === 'running'} onClick={run}>
        {getMessage(state.status === 'running' ? 'measurementRunning' : 'measurementRun')}
      </button>
      {state.status === 'failed' && (
        <p role="alert">
          {getMessage('measurementFailed')} {state.detail}
        </p>
      )}
      {state.status === 'done' && (
        <table>
          <thead>
            <tr>
              <th scope="col">{getMessage('measurementCalendar')}</th>
              <th scope="col">{getMessage('measurementType')}</th>
              <th scope="col" class="number">
                {getMessage('measurementItems')}
              </th>
              <th scope="col" class="number">
                {getMessage('measurementOccurrences')}
              </th>
              <th scope="col" class="number">
                {getMessage('measurementOpenTasks')}
              </th>
              <th scope="col" class="number">
                {getMessage('measurementDuration')}
              </th>
            </tr>
          </thead>
          <tbody>
            {state.rows.map((row) => (
              <tr key={row.calendarId}>
                <th scope="row">{row.name}</th>
                <td>{row.type}</td>
                <td class="number">{row.items}</td>
                <td class="number">{row.occurrences}</td>
                <td class="number">{row.openTasks}</td>
                <td class="number">{row.error ?? `${row.durationMs} ms`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}
