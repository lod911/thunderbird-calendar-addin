// Der Bereich Zeit finden (V44): freie Zeit eines Tages, einer Woche oder eines Monats sehen und Zeiten vorschlagen.
import { useCallback, useEffect, useRef, useState } from 'preact/hooks'
import { visibleItems } from '../../core/calendar/choice'
import type { Item } from '../../core/calendar/types'
import { freeGaps } from '../../core/find-time/gaps'
import { type EditorTarget, type ReplyTarget, replySubject } from '../../core/find-time/request'
import {
  addSlot,
  busyBlocks,
  type DayWindow,
  DRAG_START_PX,
  dragSlot,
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
import {
  type FindPosition,
  isStartOnly,
  viewAt,
  viewMonth,
  viewRange,
  viewScrolled,
  viewStepped,
  viewSwitched,
  viewTitle,
  viewWeeks,
} from '../../core/find-time/view'
import { formatDateLong, formatDuration, formatMinutes } from '../../core/format/format'
import { isBar, isScheduled } from '../../core/layout/day-grid'
import { isBookedAs } from '../../core/linked/linked'
import { findViewChoices } from '../../core/settings/options'
import {
  type Area,
  FIND_TIME_DURATIONS,
  type FindTimeOutput,
  type FindTimeView,
} from '../../core/settings/settings'
import {
  addMonths,
  DAY_MS,
  isoDate,
  isSameDay,
  minutesOfDay,
  parseIsoDate,
  startOfDay,
} from '../../core/time/days'
import { addDays } from '../../core/time/week'
import { useActions } from '../actions'
import { t, useApp, useAreas, useNow } from '../app-context'
import { Toolbar } from '../CalendarApp'
import { Icon, type IconName } from '../icons'
import { BookButton } from '../linked/BookParts'
import { ItemPanel } from '../panel/ItemPanel'
import { usePanel } from '../panel/panel-context'
import { DayHead } from '../plan/DayHead'
import { HOUR_PX, minutesToPx } from '../plan/items'
import { type DayPick, MonthView } from '../plan/MonthView'
import { Sidebar } from '../side/Sidebar'
import { TodayButton } from '../TodayButton'
import { wheelStep } from '../wheel'
import { ProposalDraft } from './ProposalDraft'

/** Was der Bereich sich merkt, auch wenn ein anderer Bereich gezeigt wird */
export interface FindState extends FindPosition {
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
  onState(state: FindState | ((current: FindState) => FindState)): void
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

/** Auch ein sehr kurzer Vorschlag bleibt lesbar */
const MIN_SLOT_PX = 17
const VIEW_ICONS: Record<FindTimeView, IconName> = { day: 'cal', week: 'week', month: 'month' }
const STEP_LABELS: Record<FindTimeView, { back: string; forward: string }> = {
  day: { back: 'findPreviousDay', forward: 'findNextDay' },
  week: { back: 'findPreviousWeek', forward: 'findNextWeek' },
  month: { back: 'findPreviousMonth', forward: 'findNextMonth' },
}
const failed = (error: unknown) => console.error('[Linus-Kalender] Lesen fehlgeschlagen', error)

export function FindArea({ area, onArea, state, onState }: Props) {
  const { store, settings, now } = useApp()
  const actions = useActions()
  const panel = usePanel()
  const areas = useAreas()
  const nowMs = useNow(now)
  const { view, dayMs, durationMinutes, slots, reply, editor } = state
  const editorSubject = editor?.subject.trim() || t('mailNoSubject')
  const { startMs, endMs } = viewRange(state)
  // Beides beginnt mit der Einstellung; was der User hier umstellt, wird nicht gemerkt
  const [startOnlyChoice, setStartOnlyChoice] = useState<boolean | null>(null)
  const [outputChoice, setOutputChoice] = useState<FindTimeOutput | null>(null)
  const startOnly = startOnlyChoice ?? isStartOnly(settings.findTimeStartOnly, view)
  useEffect(() => setStartOnlyChoice(null), [settings.findTimeStartOnly])
  useEffect(() => setOutputChoice(null), [settings.findTimeOutput])
  const window: DayWindow = { fromMinute: settings.findTimeFrom, toMinute: settings.findTimeTo }
  const [preview, setPreview] = useState<Preview | null>(null)
  const drag = useRef<Drag | null>(null)
  const wheelRest = useRef(0)
  useEffect(() => {
    store.show(startMs, endMs).catch(failed)
  }, [store, startMs, endMs])

  const hidden = settings.hiddenCalendarIds
  const filter = useCallback((list: Item[]) => visibleItems(list, hidden), [hidden])
  const items = filter(store.itemsIn(startMs, endMs))
  const days = Array.from({ length: view === 'day' ? 1 : 7 }, (_, index) => addDays(dayMs, index))
  const range = [formatMinutes(window.fromMinute), formatMinutes(window.toMinute)] as const
  const top = (minute: number) => minutesToPx(minute - window.fromMinute)

  // Was schon vorbei ist, lässt sich nicht vorschlagen (V152)
  const propose = (slot: Slot | null) => {
    if (!slot || isPast(slot, nowMs)) return
    const next = addSlot(slots, slot)
    if (next) onState({ ...state, slots: next })
    else actions.toast(t('findDuplicate'))
  }
  const timed = (slot: Slot): Slot => (startOnly ? { ...slot, shape: 'start' } : slot)
  const wholeDay = (day: number): Slot => {
    const slot = wholeDaySlot(day, window)
    return startOnly ? { ...slot, shape: 'date' } : slot
  }
  const remove = (slot: Slot) => onState({ ...state, slots: removeSlot(slots, slot.startMs) })
  const move = (next: FindPosition) => {
    setPreview(null)
    onState({ ...state, ...next })
  }
  const changeView = (next: FindTimeView, to = viewSwitched(state, next, nowMs)) => {
    if (next === view) return
    setStartOnlyChoice(null)
    move(to)
  }
  /**
   * Wie im Bereich Planen: In Tag und Woche wandern Shift und Rad tageweise, das Rad allein
   * scrollt die Uhrzeit; im Monat läuft das Rad wochenweise weiter. Dazu in Tag und Woche Strg
   * und Rad, wenn die Einstellung es will; `preventDefault` hält dabei Thunderbirds Zoom zurück.
   */
  const onWheel = (event: WheelEvent) => {
    const { shiftKey, ctrlKey } = event
    const isWanted =
      view === 'month' ? !shiftKey && !ctrlKey : ctrlKey ? settings.findTimeCtrlWheel : shiftKey
    if (!isWanted || (event.deltaY || event.deltaX) === 0) return
    event.preventDefault()
    const step = wheelStep(event, wheelRest)
    // Mitten im Ziehen bleibt die Woche stehen: Die Spalte unter der Maus gehört zu einem Tag
    if (step !== 0 && !drag.current) move(viewScrolled(state, step))
  }
  // Die Liste reicht über den gezeigten Zeitraum hinaus: Auch ihre Tage müssen gelesen sein
  useEffect(() => {
    for (const { startMs: day } of slots) store.preload(day, addDays(day, 1)).catch(failed)
  }, [store, slots])
  /**
   * Zu jedem Vorschlag, was jetzt im Kalender steht (E37, E38): der Termin, mit dem er gebucht
   * ist, und die Titel aller, die sich nur teilweise mit ihm decken.
   */
  const standings = new Map(
    slots.map((slot) => {
      const day = startOfDay(slot.startMs)
      const there = filter(store.itemsIn(day, addDays(day, 1)))
      const others = there.filter((item) => !isBookedAs(slot, item))
      return [
        slot,
        {
          booked: there.find((item) => isBookedAs(slot, item)),
          conflicts: slotConflicts(others, slot, window),
        },
      ]
    }),
  )
  const bookedAs = (slot: Slot) => standings.get(slot)?.booked
  const overlaps = (slot: Slot) => standings.get(slot)?.conflicts ?? []
  const openSlots = slots.filter((slot) => !bookedAs(slot))
  const firstBooked = slots.map(bookedAs).find((item) => item !== undefined)
  /** Was dort steht, wo noch kein Vorschlag ist; beim ganzen Tag zählt auch Ganztägiges */
  const conflictsOf = (slot: Slot) => slotConflicts(items, slot, window)
  // Das Formular zum Buchen folgt der Liste, auch wenn ein gebuchter Termin verschwindet oder eine
  // beiseitegelegte Buchung zurückkommt. Was schon dabei war und inzwischen gebucht ist, bleibt:
  // Das Formular lässt es selbst weg und nennt es.
  const booking = panel.state?.booking ? panel.state.operation : null
  const isBooking = booking !== null
  const chosen = panel.state?.booking?.slots ?? []
  const isChosen = (slot: Slot) =>
    chosen.some(({ startMs, endMs }) => startMs === slot.startMs && endMs === slot.endMs)
  const openKey = openSlots.map(({ startMs }) => startMs).join()
  useEffect(() => {
    if (isBooking) panel.setBookingSlots(slots.filter((slot) => !bookedAs(slot) || isChosen(slot)))
  }, [slots, openKey, booking])
  const book = () => panel.openBooking({ slots: openSlots })
  /** Der Monat: Ein Klick schlägt den ganzen Tag vor, ein zweiter nimmt ihn wieder weg */
  const pick: DayPick = {
    classOf: (day) => {
      const taken = slots.filter((slot) => isSameDay(slot.startMs, day))
      if (isPast(wholeDaySlot(day, window), nowMs)) return 'past'
      if (taken.length > 0) {
        return taken.some((slot) => overlaps(slot).length > 0) ? 'picked bad' : 'picked'
      }
      const weekday = new Date(day).getDay()
      const isFree = conflictsOf(wholeDaySlot(day, window)).length === 0
      return isFree && weekday !== 0 && weekday !== 6 ? 'free' : ''
    },
    label: (day) => t('findDayPick', formatDateLong(day)),
    isPicked: (day) => slots.some((slot) => isSameDay(slot.startMs, day)),
    isDisabled: (day) => isPast(wholeDaySlot(day, window), nowMs),
    onPick: (day) => {
      const slot = wholeDay(day)
      const standing = slots.find(
        (other) => other.startMs === slot.startMs && other.endMs === slot.endMs,
      )
      if (standing) remove(standing)
      else propose(slot)
    },
  }
  const show = (slot: Slot) =>
    setPreview(isPast(slot, nowMs) ? null : { slot, conflicts: conflictsOf(slot) })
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
      show(timed(dragSlot(dragging.dayMs, dragging.anchorMinute, minute, window)))
      return
    }
    const column = columnOf(event.target)
    if (!column) return setPreview(null)
    const day = parseIsoDate(column.dataset.date ?? '')
    show(timed(hoverSlot(day, minuteAt(column, event.clientY), durationMinutes, window)))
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
    const { dayMs: day, anchorMinute } = dragging
    propose(
      timed(
        dragging.hasMoved
          ? dragSlot(day, anchorMinute, minuteAt(dragging.column, event.clientY), window)
          : hoverSlot(day, anchorMinute, durationMinutes, window),
      ),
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
        <TodayButton onClick={() => move(viewAt(view, nowMs))} />
        <button
          type="button"
          class="ib"
          aria-label={t(STEP_LABELS[view].back)}
          title={t(STEP_LABELS[view].back)}
          onClick={() => move(viewStepped(state, -1))}
        >
          <Icon name="left" />
        </button>
        <button
          type="button"
          class="ib"
          aria-label={t(STEP_LABELS[view].forward)}
          title={t(STEP_LABELS[view].forward)}
          onClick={() => move(viewStepped(state, 1))}
        >
          <Icon name="right" />
        </button>
        <span class="ttl">{viewTitle(state)}</span>
        {/* biome-ignore lint/a11y/useSemanticElements: Knopfgruppe, kein Formular */}
        <div class="seg" role="group" data-act="find-view" aria-label={t('viewGroupLabel')}>
          {findViewChoices(t).map(({ value, label }) => (
            <button
              key={value}
              type="button"
              data-view={value}
              data-shrink="2"
              aria-pressed={value === view}
              title={label}
              onClick={() => changeView(value)}
            >
              <Icon name={VIEW_ICONS[value]} />
              <span class="lbl">{label}</span>
            </button>
          ))}
        </div>
        {/* Im Monat geht es um ganze Tage: Dort gibt es keine Dauer zu wählen */}
        {view !== 'month' && (
          <>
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
          </>
        )}
      </Toolbar>
      <div class="body">
        <Sidebar
          monthMs={viewMonth(state)}
          week={view === 'month' ? null : { startMs, endMs }}
          nowMs={nowMs}
          filter={filter}
          onGoto={(day) => move(viewAt(view, day))}
          onMonthStep={(direction) =>
            move(
              view === 'week'
                ? viewAt(view, addDays(dayMs, direction * 28))
                : viewAt(view, addMonths(view === 'month' ? viewMonth(state) : dayMs, direction)),
            )
          }
        />
        <div class={`zf${isBooking ? ' booking' : ''}`}>
          {view === 'month' ? (
            <div class="zg" onWheel={onWheel}>
              <MonthView
                weeks={viewWeeks(state)}
                monthMs={viewMonth(state)}
                items={items}
                nowMs={nowMs}
                selectedKey={null}
                withMonth={settings.dayMonthName}
                onShowWeek={(day) => changeView('week', viewAt('week', day))}
                pick={pick}
              />
            </div>
          ) : (
            <div class="zg wk" style={{ '--n': days.length }} onWheel={onWheel}>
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
                      onClick={() => propose(wholeDay(day))}
                    >
                      <DayHead dayMs={day} withMonth={settings.dayMonthName} />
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
                                  onClick={() => {
                                    const slot = gapSlot(day, gap, durationMinutes, nowMs)
                                    propose(slot && timed(slot))
                                  }}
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
                              class={`slot${overlaps(slot).length ? ' bad' : ''}`}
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
          )}
          <div class="zs" data-scroll="find-list">
            <div>
              <h2>{t('findProposals')}</h2>
              <p class="muted how">{t(view === 'month' ? 'findHowMonth' : 'findHow', ...range)}</p>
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
                  const conflicts = overlaps(slot)
                  return (
                    <li key={slot.startMs}>
                      <span>
                        <span class="what">{slotLabel(slot)}</span>
                        {bookedAs(slot) && <span class="ok">{t('bookMark')}</span>}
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
            <label class="frow chk" title={t('findStartOnlyHint')}>
              <input
                type="checkbox"
                data-act="start-only"
                checked={startOnly}
                onChange={(event) => setStartOnlyChoice(event.currentTarget.checked)}
              />{' '}
              {t('findStartOnly')}
            </label>
            {slots.length > 0 && (
              <BookButton
                open={openSlots}
                bookedCount={slots.length - openSlots.length}
                onBook={book}
                onShow={
                  firstBooked
                    ? () => {
                        areas?.show(firstBooked)
                        panel.openItem(firstBooked, 'linked')
                      }
                    : null
                }
              />
            )}
            {slots.length > 0 && (
              <ProposalDraft
                slots={slots}
                reply={reply}
                editor={editor}
                output={outputChoice ?? settings.findTimeOutput}
                onOutput={setOutputChoice}
                onEditorGone={() => onState({ ...state, editor: null })}
              />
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
