// Der Bereich Zeit finden (V44): freie Zeit einer Woche sehen und Zeiten vorschlagen.
import { useCallback, useEffect, useRef, useState } from 'preact/hooks'
import { visibleItems } from '../../core/calendar/choice'
import type { Item } from '../../core/calendar/types'
import { freeGaps } from '../../core/find-time/gaps'
import { type EditorTarget, type ReplyTarget, replySubject } from '../../core/find-time/request'
import {
  addSlot,
  busyBlocks,
  type DayWindow,
  dragSlot,
  findTitle,
  gapSlot,
  hoverSlot,
  isPast,
  removeSlot,
  type Slot,
  slotConflicts,
  slotLabel,
  slotTime,
  wholeDaySlot,
} from '../../core/find-time/slots'
import { tableHtml, tableRows, tableText } from '../../core/find-time/table'
import { formatDuration, formatMinutes, weekdayShort } from '../../core/format/format'
import { isBar, isScheduled } from '../../core/layout/day-grid'
import { mailProblem } from '../../core/mail/outcome'
import { type Area, FIND_TIME_DURATIONS } from '../../core/settings/settings'
import {
  DAY_MS,
  isoDate,
  isSameDay,
  minutesOfDay,
  parseIsoDate,
  startOfDay,
  startOfMonth,
} from '../../core/time/days'
import { addDays, startOfWeek } from '../../core/time/week'
import { useActions } from '../actions'
import { t, useApp, useNow } from '../app-context'
import { Toolbar } from '../CalendarApp'
import { Icon } from '../icons'
import { ItemPanel } from '../panel/ItemPanel'
import { HOUR_PX, minutesToPx } from '../plan/items'
import { Sidebar } from '../side/Sidebar'

/** Was der Bereich sich merkt, auch wenn ein anderer Bereich gezeigt wird */
export interface FindState {
  weekMs: number
  durationMinutes: number
  slots: Slot[]
  /** Die Einladung, auf welche die Tabelle antwortet (V155); sonst geht sie in eine neue Mail */
  reply: ReplyTarget | null
  /** Die Mail, die im Linus-Editor offen ist und die Tabelle erhält (K8.9); nie zugleich mit `reply` */
  editor: EditorTarget | null
}

interface Props {
  area: Area
  onArea(area: Area): void
  state: FindState
  onState(state: FindState): void
}

/** Der Rahmen unter der Maus oder die gezogene Zeitspanne */
interface Preview {
  slot: Slot
  conflicts: string[]
}

interface Drag {
  column: HTMLElement
  dayMs: number
  startY: number
  anchorMinute: number
  hasMoved: boolean
}

/** Ab so vielen Pixeln ist es ein Ziehen und kein Klick */
const DRAG_START_PX = 4
/** Auch ein sehr kurzer Vorschlag bleibt lesbar */
const MIN_SLOT_PX = 17
const failed = (error: unknown) => console.error('[Linus-Kalender] Lesen fehlgeschlagen', error)

export function FindArea({ area, onArea, state, onState }: Props) {
  const { store, settings, now, mail } = useApp()
  const actions = useActions()
  const nowMs = useNow(now)
  const { weekMs, durationMinutes, slots, reply, editor } = state
  const editorSubject = editor?.subject.trim() || t('mailNoSubject')
  const dateFormat = settings.findTimeDateFormat
  const [problem, setProblem] = useState<{ text: string; isGone: boolean } | null>(null)
  const weekEndMs = addDays(weekMs, 7)
  const window: DayWindow = { fromMinute: settings.findTimeFrom, toMinute: settings.findTimeTo }
  const [preview, setPreview] = useState<Preview | null>(null)
  const drag = useRef<Drag | null>(null)
  useEffect(() => {
    store.show(weekMs, weekEndMs).catch(failed)
  }, [store, weekMs, weekEndMs])

  const hidden = settings.hiddenCalendarIds
  const filter = useCallback((list: Item[]) => visibleItems(list, hidden), [hidden])
  const items = filter(store.itemsIn(weekMs, weekEndMs))
  const days = Array.from({ length: 7 }, (_, index) => addDays(weekMs, index))
  const range = [formatMinutes(window.fromMinute), formatMinutes(window.toMinute)] as const
  const top = (minute: number) => minutesToPx(minute - window.fromMinute)

  // Was schon vorbei ist, lässt sich nicht vorschlagen (V152)
  const propose = (slot: Slot | null) => {
    if (!slot || isPast(slot, nowMs)) return
    const next = addSlot(slots, slot)
    if (next) onState({ ...state, slots: next })
    else actions.toast(t('findDuplicate'))
  }
  const remove = (slot: Slot) => onState({ ...state, slots: removeSlot(slots, slot.startMs) })
  // Öffnet Thunderbirds Fenster zum Verfassen; gesendet wird nur, was der User dort abschickt
  const insert = () => {
    const table = { html: tableHtml(slots, dateFormat, t), text: tableText(slots, dateFormat, t) }
    if (editor) {
      void mail.insertTable(editor.windowId, table).then((outcome) => {
        const isGone = outcome.status === 'gone'
        const text = isGone ? t('findEditorGone') : mailProblem('compose', outcome, t)
        setProblem(text === null ? null : { text, isGone })
        // Ohne offene Mail bleibt der Weg in eine neue; die Vorschläge bleiben stehen
        if (isGone) onState({ ...state, editor: null })
      })
      return
    }
    const kind = reply ? 'reply' : 'compose'
    const going = reply ? mail.replyWithTable(reply.messageId, table) : mail.composeTable(table)
    void going.then((outcome) => {
      const text = mailProblem(kind, outcome, t)
      setProblem(text === null ? null : { text, isGone: outcome.status === 'gone' })
    })
  }
  const show = (slot: Slot) =>
    setPreview(isPast(slot, nowMs) ? null : { slot, conflicts: slotConflicts(items, slot) })
  const minuteAt = (column: HTMLElement, clientY: number) =>
    window.fromMinute + ((clientY - column.getBoundingClientRect().top) / HOUR_PX) * 60
  const columnOf = (target: EventTarget | null) =>
    target instanceof Element && !target.closest('button')
      ? target.closest<HTMLElement>('.fc')
      : null

  const onPointerMove = (event: PointerEvent) => {
    const dragging = drag.current
    if (dragging) {
      if (Math.abs(event.clientY - dragging.startY) > DRAG_START_PX) dragging.hasMoved = true
      if (!dragging.hasMoved) return
      const minute = minuteAt(dragging.column, event.clientY)
      show(dragSlot(dragging.dayMs, dragging.anchorMinute, minute, window))
      return
    }
    const column = columnOf(event.target)
    if (!column) return setPreview(null)
    const dayMs = parseIsoDate(column.dataset.date ?? '')
    show(hoverSlot(dayMs, minuteAt(column, event.clientY), durationMinutes, window))
  }
  const onPointerDown = (event: PointerEvent) => {
    const column = columnOf(event.target)
    if (!column || event.button !== 0) return
    event.preventDefault()
    drag.current = {
      column,
      dayMs: parseIsoDate(column.dataset.date ?? ''),
      startY: event.clientY,
      anchorMinute: minuteAt(column, event.clientY),
      hasMoved: false,
    }
  }
  const onPointerUp = (event: PointerEvent) => {
    const dragging = drag.current
    if (!dragging) return
    drag.current = null
    setPreview(null)
    const { dayMs, anchorMinute } = dragging
    propose(
      dragging.hasMoved
        ? dragSlot(dayMs, anchorMinute, minuteAt(dragging.column, event.clientY), window)
        : hoverSlot(dayMs, anchorMinute, durationMinutes, window),
    )
  }
  // Wer beim Ziehen die Spalte verlässt und dort loslässt, setzt den Vorschlag trotzdem
  const handlers = useRef({ onPointerMove, onPointerUp })
  handlers.current = { onPointerMove, onPointerUp }
  useEffect(() => {
    const move = (event: PointerEvent) => {
      if (drag.current) handlers.current.onPointerMove(event)
    }
    const up = (event: PointerEvent) => handlers.current.onPointerUp(event)
    globalThis.addEventListener('pointermove', move)
    globalThis.addEventListener('pointerup', up)
    return () => {
      globalThis.removeEventListener('pointermove', move)
      globalThis.removeEventListener('pointerup', up)
    }
  }, [])

  return (
    <>
      <Toolbar area={area} onArea={onArea}>
        <button
          type="button"
          class="ib"
          aria-label={t('findPreviousWeek')}
          title={t('findPreviousWeek')}
          onClick={() => onState({ ...state, weekMs: addDays(weekMs, -7) })}
        >
          <Icon name="left" />
        </button>
        <button
          type="button"
          class="ib"
          aria-label={t('findNextWeek')}
          title={t('findNextWeek')}
          onClick={() => onState({ ...state, weekMs: addDays(weekMs, 7) })}
        >
          <Icon name="right" />
        </button>
        <span class="ttl">{findTitle(weekMs)}</span>
        <span class="muted durlab">{t('findDuration')}</span>
        <select
          data-act="duration"
          aria-label={t('findDurationLabel')}
          value={String(durationMinutes)}
          onChange={(event) =>
            onState({ ...state, durationMinutes: Number(event.currentTarget.value) })
          }
        >
          {FIND_TIME_DURATIONS.map((minutes) => (
            <option key={minutes} value={String(minutes)}>
              {formatDuration(minutes)}
            </option>
          ))}
        </select>
      </Toolbar>
      <div class="body">
        <Sidebar
          monthMs={startOfMonth(weekMs)}
          week={{ startMs: weekMs, endMs: weekEndMs }}
          nowMs={nowMs}
          filter={filter}
          onGoto={(dayMs) => onState({ ...state, weekMs: startOfWeek(dayMs) })}
          onMonthStep={(direction) =>
            onState({ ...state, weekMs: startOfWeek(addDays(weekMs, direction * 28)) })
          }
        />
        <div class="zf">
          <div class="zg wk" style={{ '--n': 7 }}>
            <div class="wkh">
              <div />
              {days.map((day) => {
                const allDay = items.filter(
                  (item) =>
                    isScheduled(item) &&
                    isBar(item) &&
                    item.startMs < day + DAY_MS &&
                    item.endMs > day,
                )
                return (
                  <button
                    key={day}
                    type="button"
                    class={`dh${isSameDay(day, nowMs) ? ' today' : ''}`}
                    data-act="whole-day"
                    disabled={day < startOfDay(nowMs)}
                    data-date={isoDate(day)}
                    title={t('findWholeDay', ...range)}
                    onClick={() => propose(wholeDaySlot(day, window))}
                  >
                    <span class="wd">{weekdayShort(day)}</span>
                    <b>{new Date(day).getDate()}</b>
                    {allDay.length > 0 && (
                      <span class="ad">
                        {t('findAllDay', allDay.map((item) => item.title).join(', '))}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
            <div
              class="tgs"
              data-scroll="find"
              onPointerMove={onPointerMove}
              onPointerDown={onPointerDown}
              onPointerLeave={() => !drag.current && setPreview(null)}
            >
              <div class="tg">
                <div class="tgh" style={{ height: `${top(window.toMinute)}px` }}>
                  {hourMarks(window).map((minute, index) => (
                    <span
                      key={minute}
                      class={index === 0 ? 'first' : undefined}
                      style={{ top: `${top(minute)}px` }}
                    >
                      {formatMinutes(minute)}
                    </span>
                  ))}
                </div>
                {days.map((day) => {
                  const weekday = new Date(day).getDay()
                  const isWeekend = weekday === 0 || weekday === 6
                  const isPastDay = day < startOfDay(nowMs)
                  return (
                    <div
                      key={day}
                      class={`fc${isWeekend ? ' we' : ''}${isPastDay ? ' past' : ''}`}
                      style={{ height: `${top(window.toMinute)}px` }}
                      data-date={isoDate(day)}
                    >
                      {!isWeekend &&
                        !isPastDay &&
                        freeGaps(items, day, { ...window, minMinutes: durationMinutes }).map(
                          (gap) => {
                            const range = [
                              formatMinutes(gap.startMinute),
                              formatMinutes(gap.endMinute),
                            ] as const
                            // Mit der Maus gilt der Klick ins Raster; der Knopf ist für die Tastatur
                            return (
                              <button
                                key={gap.startMinute}
                                type="button"
                                class="gap"
                                aria-label={t('findGapLabel', ...range)}
                                style={{
                                  top: `${top(gap.startMinute) + 1}px`,
                                  height: `${minutesToPx(gap.endMinute - gap.startMinute) - 2}px`,
                                }}
                                onClick={() => propose(gapSlot(day, gap, durationMinutes, nowMs))}
                              >
                                <span class="gl">{t('pickFree', ...range)}</span>
                              </button>
                            )
                          },
                        )}
                      {busyBlocks(items, day)
                        .filter(
                          (block) =>
                            block.endMinute > window.fromMinute &&
                            block.startMinute < window.toMinute,
                        )
                        .map((block) => {
                          const from = Math.max(block.startMinute, window.fromMinute)
                          const to = Math.min(block.endMinute, window.toMinute)
                          return (
                            <div
                              key={block.startMinute}
                              class="busy"
                              title={block.title}
                              style={{
                                top: `${top(from)}px`,
                                height: `${minutesToPx(to - from) - 1}px`,
                              }}
                            >
                              {block.title}
                            </div>
                          )
                        })}
                      {slots
                        .filter((slot) => isSameDay(slot.startMs, day))
                        .map((slot) => (
                          <div
                            key={slot.startMs}
                            class={`slot${slotConflicts(items, slot).length ? ' bad' : ''}`}
                            style={{
                              top: `${top(minutesOfDay(slot.startMs))}px`,
                              height: `${Math.max(minutesToPx((slot.endMs - slot.startMs) / 60_000) - 1, MIN_SLOT_PX)}px`,
                            }}
                          >
                            <span class="tm">{slotTime(slot)}</span>
                            <button
                              type="button"
                              aria-label={t('findRemoveSlot')}
                              title={t('findRemoveSlot')}
                              onClick={() => remove(slot)}
                            >
                              <Icon name="x" />
                            </button>
                          </div>
                        ))}
                      {preview && isSameDay(preview.slot.startMs, day) && (
                        <div
                          class={`pv${preview.conflicts.length ? ' bad' : ''}`}
                          style={{
                            top: `${top(minutesOfDay(preview.slot.startMs))}px`,
                            height: `${Math.max(minutesToPx((preview.slot.endMs - preview.slot.startMs) / 60_000) - 1, MIN_SLOT_PX - 1)}px`,
                          }}
                        >
                          {preview.conflicts.length
                            ? t('findBusy', slotTime(preview.slot), preview.conflicts.join(', '))
                            : slotTime(preview.slot)}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
          <div class="zs" data-scroll="find-list">
            <div>
              <h2>{t('findProposals')}</h2>
              <p class="muted how">{t('findHow', ...range)}</p>
            </div>
            {reply && (
              <div class="bez">
                <span class="what">
                  {t('findReplyTo', reply.sender, replySubject(reply.subject))}
                </span>
                <button
                  type="button"
                  class="ib"
                  aria-label={t('findReplyDrop')}
                  title={t('findReplyDrop')}
                  onClick={() => onState({ ...state, reply: null })}
                >
                  <Icon name="x" />
                </button>
              </div>
            )}
            {editor && (
              <div class="bez">
                <span class="what">{t('findEditorFor', editorSubject)}</span>
                <button
                  type="button"
                  class="ib"
                  aria-label={t('findEditorDrop')}
                  title={t('findEditorDrop')}
                  onClick={() => onState({ ...state, editor: null })}
                >
                  <Icon name="x" />
                </button>
              </div>
            )}
            {slots.length > 0 ? (
              <ol>
                {slots.map((slot) => {
                  const conflicts = slotConflicts(items, slot)
                  return (
                    <li key={slot.startMs}>
                      <span>
                        <span class="what">{slotLabel(slot)}</span>
                        {conflicts.length > 0 && (
                          <span class="bad">{t('findOverlap', conflicts.join(', '))}</span>
                        )}
                      </span>
                      <button
                        type="button"
                        class="ib"
                        aria-label={t('findRemove')}
                        title={t('findRemove')}
                        onClick={() => remove(slot)}
                      >
                        <Icon name="x" />
                      </button>
                    </li>
                  )
                })}
              </ol>
            ) : (
              <div class="dayp">{t('findEmpty')}</div>
            )}
            {slots.length > 0 && (
              <>
                <button type="button" class="btn pri" data-act="insert" onClick={insert}>
                  <Icon name="table" />
                  {t(editor ? 'findInsertEditor' : reply ? 'findInsertReply' : 'findInsertNew')}
                </button>
                {problem && (
                  <span class="muted" data-note={problem.isGone ? 'mail-gone' : 'mail-problem'}>
                    {problem.text}
                  </span>
                )}
                <div class="draft">
                  <div class="muted">
                    {editor
                      ? t('findPreviewEditor', editorSubject)
                      : reply
                        ? t('findPreviewReply', reply.sender, replySubject(reply.subject))
                        : t('findPreviewNew')}
                  </div>
                  <p>{t('findTableIntro')}</p>
                  <table>
                    <thead>
                      <tr>
                        <th>{t('findTableDate')}</th>
                        <th>{t('findTableTime')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {tableRows(slots, dateFormat, t).map((row) => (
                        <tr key={`${row.date} ${row.time}`}>
                          <td>{row.date}</td>
                          <td>{row.time}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p class="muted fmt">{t('findFormatHint')}</p>
              </>
            )}
          </div>
        </div>
        <ItemPanel filter={filter} />
      </div>
    </>
  )
}

/** Der Beginn des Tages und die vollen Stunden danach, ohne das Ende (V160) */
function hourMarks({ fromMinute, toMinute }: DayWindow): number[] {
  const marks = [fromMinute]
  for (let minute = (Math.floor(fromMinute / 60) + 1) * 60; minute < toMinute; minute += 60) {
    // Beginnt der Tag kurz vor einer vollen Stunde, stünden zwei Beschriftungen ineinander
    if (minute - fromMinute >= 30) marks.push(minute)
  }
  return marks
}
