// Das seitliche Feld: ein neuer oder bestehender Eintrag wird bearbeitet (E4). Gespeichert wird
// erst mit «Speichern»; bis dahin lebt alles im Entwurf (core/panel/draft).
import type { ComponentChildren } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { endsWaiting } from '../../core/assign/assign'
import { writableCalendars } from '../../core/calendar/choice'
import { describeRule } from '../../core/calendar/repeat-rule'
import type { Item, ItemType } from '../../core/calendar/types'
import type { Slot } from '../../core/find-time/slots'
import { describeWhen, formatDateLong, formatDuration, formatTime } from '../../core/format/format'
import { concernsGroup, othersOf } from '../../core/linked/linked'
import { atLevel, excerptChoice } from '../../core/mail/excerpt'
import { htmlOfText } from '../../core/panel/description'
import {
  type Draft,
  descriptionReplaced,
  draftAsItem,
  draftChanges,
  draftItem,
  draftOverlaps,
  invalidAttendees,
  isBegunBesidesTime,
  isRepeatChanged,
  isUnsaved,
  normalized,
  rebased,
  shifted,
  withAllDay,
  withDate,
  withEndDay,
  withEndMinute,
  withEstimate,
  withoutDate,
  withPick,
  withStartMinute,
  withType,
} from '../../core/panel/draft'
import {
  calendarLabel,
  estimateChoices,
  reminderChoices,
  reminderLabel,
} from '../../core/panel/options'
import type { PickTarget } from '../../core/pick/pick'
import { recentOf } from '../../core/quick/quick'
import { SHIFT_KEYS, shiftLabel } from '../../core/shift/shift'
import { LOST_OCCURRENCE, rowKey } from '../../core/store/calendar-store'
import { MINUTE_MS, startOfDay } from '../../core/time/days'
import { addDays } from '../../core/time/week'
import { linkedQuestion } from '../../core/write/question'
import { errorText, useActions } from '../actions'
import { DEFAULT_COLOR, t, useApp, useAreas } from '../app-context'
import { Icon } from '../icons'
import { BookTimes } from '../linked/BookParts'
import { LinkedTab, PanelTabs } from '../linked/LinkedTab'
import { ownLinkId, useBookTimes, useLinkedActions, useLinkedGroup } from '../linked/linked-actions'
import { WhenPicker } from '../pick/WhenPicker'
import { AssignDialog, AssignSection } from './AssignParts'
import { Description } from './Description'
import { MailFinds, MailSection } from './MailParts'
import { usePanelGrip } from './PanelGrip'
import { PlaceField } from './PlaceField'
import { type PanelState, useDraftContext, usePanel } from './panel-context'
import { RepeatDialog } from './RepeatDialog'
import { useToastRoom } from './toast-room'

interface Props {
  /** Nur die Einträge der eingeblendeten Kalender */
  filter(items: Item[]): Item[]
}

type DateField = 'start' | 'end'
interface FieldError {
  field: 'title' | 'attendees'
  text: string
}

const TYPES: { type: ItemType; label: string; icon: 'cal' | 'task' }[] = [
  { type: 'event', label: 'typeEvent', icon: 'cal' },
  { type: 'task', label: 'typeTask', icon: 'task' },
]

/** «09:30» als Minuten seit Mitternacht; `null`, solange das Feld nicht fertig ausgefüllt ist */
function minutesOf(value: string): number | null {
  const parts = /^(\d{2}):(\d{2})$/.exec(value)
  return parts ? Number(parts[1]) * 60 + Number(parts[2]) : null
}

const inputValue = (event: Event): string =>
  (event.currentTarget as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement).value

const descriptionHtml = (of: { descriptionHtml: string; descriptionText: string }): string =>
  of.descriptionHtml || htmlOfText(of.descriptionText)

const NO_SLOTS: Slot[] = []

export function ItemPanel({ filter }: Props) {
  const { state } = usePanel()
  return state && <OpenPanel state={state} filter={filter} />
}

function OpenPanel({ state, filter }: Props & { state: PanelState }) {
  const { draft, isStandard, booking, operation } = state
  const { store, settings, updateSettings, mailWindow } = useApp()
  const panel = usePanel()
  const actions = useActions()
  const linked = useLinkedActions()
  const times = useBookTimes(booking?.slots ?? NO_SLOTS, operation, panel.isWriting)
  const linkId = ownLinkId(draft.item)
  const group = useLinkedGroup(linkId)
  const hasGroup = linkId !== null && group.length > 1
  const isLinkedTab = hasGroup && state.tab === 'linked'
  const context = useDraftContext()
  const [error, setError] = useState<FieldError | null>(null)
  const areas = useAreas()
  /** «Zeit finden» wurde gedrückt, obwohl noch nicht gespeichert ist (V153) */
  const [isFindBlocked, setFindBlocked] = useState(false)
  const [isAssigning, setAssigning] = useState(false)
  const [isRepeating, setRepeating] = useState(false)
  const [picking, setPicking] = useState<DateField | null>(null)
  const [isReplaced, setReplaced] = useState(false)

  // Im Fenster bei der Mail braucht das Overlay «Wann?» Platz (V135)
  const isPicking = picking !== null
  const wasPicking = useRef(false)
  useEffect(() => {
    if (isPicking !== wasPicking.current) mailWindow?.setWide(isPicking)
    wasPicking.current = isPicking
  }, [isPicking, mailWindow])
  const root = useRef<HTMLElement>(null)
  const { width, grip } = usePanelGrip(root)
  useToastRoom(root)
  const titleInput = useRef<HTMLInputElement>(null)
  const attendeesInput = useRef<HTMLInputElement>(null)

  const { item } = draft
  /** Woran gemessen wird, ob die Beschreibung geändert ist */
  const base = item ?? state.origin
  const isTask = draft.type === 'task'
  const isLocked = item?.isReadOnly ?? false
  const hasDate = draft.startMs !== null && draft.endMs !== null
  const isTimed = hasDate && !draft.isAllDay
  const set = (change: (current: Draft) => Draft, keepsStandard = false) =>
    panel.update(change, keepsStandard)
  /** Felder, die mit Datum und Zeit nichts zu tun haben */
  const setField = (fields: Partial<Draft>) => set((current) => ({ ...current, ...fields }), true)

  const isAsking = useRef(false)
  isAsking.current = actions.isAsking
  // Fokus ins Feld, sobald es einen anderen Eintrag zeigt; nach dem Schliessen zurück. Eine offene
  // Rückfrage behält ihn.
  useEffect(() => {
    const before = document.activeElement
    // Was zum vorherigen Eintrag gehörte, gilt für diesen nicht
    setReplaced(false)
    setError(null)
    setFindBlocked(false)
    setAssigning(false)
    setRepeating(false)
    setPicking(null)
    if (!isAsking.current) (isLocked ? root.current : titleInput.current)?.focus()
    return () => {
      if (isAsking.current) return
      if (before instanceof HTMLElement && before.isConnected) before.focus()
    }
  }, [operation])

  // Der Eintrag wurde bei offenem Feld gezogen, abgehakt oder anderswo geändert
  const fresh = item ? store.find(item) : undefined
  useEffect(() => {
    // Beim Schreiben zeigt der Speicher den Eintrag schon geändert. Gälte das hier, wären die
    // Eingaben nach einem Fehlschlag mit zurückgenommen.
    if (!fresh || fresh === item || panel.isWriting) return
    // Bei der Beschreibung gewinnt die neuere Fassung von anderswo; das Feld sagt es (V35)
    if (descriptionReplaced(draft, fresh)) setReplaced(true)
    panel.update((current) => rebased(current, fresh), true)
  }, [fresh, item, draft, panel.update, panel.isWriting])

  // Für die Warnung bei Überschneidung muss der Tag des Entwurfs gelesen sein
  const dayMs = draft.startMs === null ? null : startOfDay(draft.startMs)
  useEffect(() => {
    if (dayMs !== null) store.preload(dayMs, addDays(dayMs, 1)).catch(() => {})
  }, [store, dayMs])
  const overlaps =
    dayMs === null || booking
      ? []
      : draftOverlaps(draft, filter(store.itemsIn(dayMs, addDays(dayMs, 2))))

  const calendars = writableCalendars(store.calendars, draft.type)
  const ownCalendar = store.calendar(draft.calendarId)
  const listed =
    ownCalendar && !calendars.includes(ownCalendar) ? [ownCalendar, ...calendars] : calendars
  const canBeTask = writableCalendars(store.calendars, 'task').length > 0

  /**
   * Was von der Mail in diesem Kalender gespeichert wird. Beim ersten Eintrag in einen Kalender
   * auf einem Server wird gefragt und die Antwort gemerkt (V72).
   * @returns `null`: abgebrochen
   */
  async function mailToSave(tidy: Draft): Promise<Draft | null> {
    const isNewHere = !tidy.item || tidy.calendarId !== tidy.item.calendarId
    if (!tidy.mail?.excerpt || !isNewHere) return tidy
    const calendar = store.calendar(tidy.calendarId)
    let level = excerptChoice(calendar, settings.excerptLevels)
    if (level === 'ask') {
      const answer = await actions.askExcerpt(calendar?.name ?? '')
      if (!answer) return null
      updateSettings({ excerptLevels: { ...settings.excerptLevels, [tidy.calendarId]: answer } })
      level = answer
    }
    return { ...tidy, mail: atLevel(tidy.mail, level) }
  }

  /**
   * @param isToggling «Erledigt» oder «Wieder offen»: Was im Feld geändert wurde, geht im selben
   *   Auftrag mit, mit einer Meldung und einem «Rückgängig» (V128)
   */
  async function save(isToggling = false) {
    const entered = normalized(draft, context)
    if (!entered.title) {
      setError({ field: 'title', text: t('panelTitleMissing') })
      return titleInput.current?.focus()
    }
    const incomplete = entered.type === 'event' ? invalidAttendees(entered.attendees) : []
    if (incomplete.length > 0) {
      setError({ field: 'attendees', text: t('panelAttendeesInvalid', incomplete.join(', ')) })
      return attendeesInput.current?.focus()
    }
    setError(null)
    await panel.write(
      operation,
      () => written(entered, isToggling),
      draft,
      (saved) => reopened(entered, saved),
    )
  }

  /** @returns Der gespeicherte Eintrag; `null`: abgebrochen oder gescheitert */
  async function written(entered: Draft, isToggling: boolean): Promise<Item | null> {
    const tidy = await mailToSave(entered)
    if (!tidy) return null
    const calendarName = store.calendar(tidy.calendarId)?.name ?? ''
    const saved = (entry: Item) =>
      t(
        entry.type === 'task' ? 'toastSavedTask' : 'toastSavedEvent',
        calendarName,
        describeWhen(entry, t),
      )
    if (booking) {
      const entry = draftItem(tidy)
      const preview = { ...draftAsItem(tidy), attendees: entry.attendees ?? [] }
      if (times.open.length === 0) return null
      return linked.book(entry, preview, times.open, operation)
    }
    if (!tidy.item) {
      const entry = draftItem(tidy)
      const preview = { ...draftAsItem(tidy), attendees: entry.attendees ?? [] }
      // Aus dem Fenster bei der Mail führt die Meldung in den Kalender
      const more =
        mailWindow &&
        ((entry: Item) => ({
          label: t('mailShowInCalendar'),
          run: () => mailWindow.showInCalendar(entry),
        }))
      const added = await actions.create(entry, preview, saved, more ?? undefined, operation)
      // Was aus einer Mail über das Feld gespeichert wurde, steht danach bei den Schnellaktionen
      const recent = added && mailWindow && tidy.mail ? recentOf(preview, context.nowMs) : null
      if (recent) mailWindow?.remember(recent)
      return added
    }
    const drafted = draftChanges(tidy)
    const { changes: edited, calendarId, type } = drafted
    // Gelesen wird frisch: Die Gruppe kann sich seit dem Öffnen geändert haben
    let all: Item[] = []
    try {
      if (linkId && concernsGroup(drafted)) all = await store.linked(linkId)
    } catch (caught) {
      // Ohne die Gruppe liesse sich nicht fragen; still nur den einen zu ändern wäre falsch
      const text = t('saveFailed', tidy.item.title, errorText(caught))
      actions.toast(text, { about: [rowKey(tidy.item)], isError: true })
      return null
    }
    const others = othersOf(tidy.item, all)
    if (others.length > 0) {
      const answer = await actions.ask(linkedQuestion(tidy.item, others, 'change'))
      if (!answer) return null
      if (answer.allLinked) {
        const own = await linked.saveAll(tidy, all)
        return own
      }
    }
    const wasDone = tidy.item.isCompleted
    const changes = endsWaiting(
      tidy.item,
      isToggling ? { ...edited, isCompleted: !wasDone } : edited,
    )
    const toggled = () => t(wasDone ? 'toastReopened' : 'toastDone', tidy.title)
    if (calendarId || type) {
      const converted = (entry: Item) =>
        t(type === 'task' ? 'toastToTask' : 'toastToEvent', entry.title, describeWhen(entry, t))
      return actions.move(
        tidy.item,
        { ...(calendarId && { calendarId }), ...(type && { type }) },
        changes,
        isToggling ? toggled : type ? converted : saved,
      )
    }
    if (Object.keys(changes).length === 0) return tidy.item
    const message = isToggling ? toggled() : saved({ ...tidy.item, ...changes })
    return actions.change(tidy.item, changes, message)
  }

  /**
   * Ging ein Vorkommen an die ganze Serie, liefert das Speichern die Serie. Wer weitergeschrieben
   * hat, bearbeitet aber weiterhin sein Vorkommen; mit der Zeit kann dessen Kennung gewandert sein.
   */
  async function reopened(entered: Draft, saved: Item): Promise<Item> {
    const { item: before, startMs, endMs, isAllDay } = entered
    const isSeriesNow = before?.recurrenceId && saved.recurrenceId === null && saved.isSeries
    if (!isSeriesNow) return saved
    // Mit einer neuen Zeit kann die alte Kennung einem anderen Vorkommen gehören
    const recurrenceId = startMs === before.startMs ? before.recurrenceId : null
    // Gespeichert ist bereits; ein Lesefehler ändert daran nichts
    const found =
      startMs === null
        ? undefined
        : await store.occurrenceAt({ ...saved, recurrenceId }, startMs).catch(() => undefined)
    return found ?? { ...saved, startMs, endMs, isAllDay, recurrenceId: LOST_OCCURRENCE }
  }

  async function finish(run: (entry: Item) => Promise<boolean>) {
    if (item) await panel.write(operation, () => run(item))
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.stopPropagation()
      panel.close()
    } else if (
      event.key === 'Enter' &&
      (event.ctrlKey || event.metaKey) &&
      !isLocked &&
      !isLinkedTab
    ) {
      event.preventDefault()
      void save()
    }
  }

  const onPick = (target: PickTarget) => {
    const field = picking
    setPicking(null)
    if (field === 'start') return set((current) => withPick(current, target, context))
    if (!('dayMs' in target) || target.dayMs === null) return
    const day = startOfDay(target.dayMs)
    set((current) => withEndDay(current, day))
  }

  const dateButton = (field: DateField, ms: number | null, empty: string) => (
    <button
      type="button"
      class="btn datebtn"
      data-f={field}
      title={t('panelPickHint')}
      disabled={isLocked}
      onClick={() => setPicking(field)}
    >
      <Icon name="cal" />
      {ms === null ? empty : formatDateLong(ms)}
    </button>
  )
  const startButton = dateButton('start', draft.startMs, t('panelPickDate'))
  const check = (name: string, label: string, isChecked: boolean, isDisabled: boolean) => (
    <label class="frow chk">
      <input
        type="checkbox"
        data-f={name}
        checked={isChecked}
        disabled={isLocked || isDisabled}
        onChange={(event) => {
          const isOn = (event.currentTarget as HTMLInputElement).checked
          if (name === 'allDay') set((current) => withAllDay(current, isOn, context))
          else set((current) => (isOn ? withoutDate(current) : withDate(current, context)))
        }}
      />{' '}
      {label}
    </label>
  )
  const timeInput = (name: string, label: string, ms: number, apply: typeof withStartMinute) => (
    <input
      type="time"
      data-f={name}
      aria-label={label}
      value={formatTime(ms)}
      disabled={isLocked}
      onInput={(event) => {
        const minute = minutesOf(inputValue(event))
        if (minute !== null) set((current) => apply(current, minute))
      }}
    />
  )
  const field = (id: string, label: string, children: ComponentChildren) => (
    <div class="fld">
      <label for={`lk-${id}`}>{label}</label>
      {children}
    </div>
  )

  const repeatStartMs = draft.startMs ?? context.nowMs
  const isSeriesReplaced = item?.recurrenceId != null && isRepeatChanged(draft)
  // Ohne Absenderadresse geht nichts an die Eingeladenen: sagen, statt still nichts zu senden (V123)
  const hasNoSender =
    !isTask &&
    draft.attendees.trim() !== '' &&
    ownCalendar !== undefined &&
    !ownCalendar.hasSender &&
    !ownCalendar.notifiesAttendees
  // Ein einzelnes Vorkommen in einem anderen Kalender kennt Thunderbird nicht (V120)
  const isWholeSeries =
    item?.recurrenceId != null && (draft.calendarId !== item.calendarId || draft.type !== item.type)

  return (
    <>
      <aside
        ref={root}
        class="panel"
        style={{ '--panel-w': `${width}px` }}
        tabIndex={-1}
        aria-label={t(isTask ? 'panelEditTask' : 'panelEditEvent')}
        onKeyDown={onKeyDown}
      >
        <div class="ph">
          {booking ? (
            <b>{t('bookTitle')}</b>
          ) : (
            // biome-ignore lint/a11y/useSemanticElements: Knopfgruppe, kein Formular
            <div class="seg" role="group" aria-label={t('panelTypeLabel')}>
              {TYPES.map(({ type, label, icon }) => (
                <button
                  key={type}
                  type="button"
                  data-type={type}
                  aria-pressed={draft.type === type}
                  disabled={isLocked || (type === 'task' && !canBeTask)}
                  onClick={() =>
                    set((current) => withType(current, type, context, isStandard), true)
                  }
                >
                  <Icon name={icon} />
                  {t(label)}
                </button>
              ))}
            </div>
          )}
          <span class="sp" />
          <button
            type="button"
            class="ib"
            data-act="close"
            aria-label={t('buttonClose')}
            title={t('buttonClose')}
            onClick={panel.close}
          >
            <Icon name="x" />
          </button>
        </div>

        {hasGroup && <PanelTabs tab={state.tab} count={group.length} onTab={panel.setTab} />}
        {isLinkedTab && item && (
          <LinkedTab item={item} group={group} isUnsaved={isUnsaved(draft)} />
        )}
        {/* Bleibt hinter der zweiten Lasche stehen: Sonst ginge verloren, was getippt ist */}
        <div class={`pc${isLinkedTab ? ' off' : ''}`}>
          {isLocked && (
            <div class="dayp">
              <Icon name="lock" />
              {t('panelReadOnly')}
            </div>
          )}
          {item?.isProvisional && !item.isInvitation && !isLocked && !isTask && (
            <div class="lkhead">
              <span class="chip prov">{t('linkedProvisional')}</span>
              <button
                type="button"
                class="btn sm"
                data-act="confirm-one"
                onClick={() => void linked.confirm([item])}
              >
                <Icon name="check" />
                {t('linkedConfirmOne')}
              </button>
            </div>
          )}
          <div class="fld">
            <input
              ref={titleInput}
              class="ttl"
              type="text"
              data-f="title"
              aria-label={t('panelTitleLabel')}
              aria-invalid={error?.field === 'title'}
              placeholder={t(isTask ? 'panelTitleTask' : 'panelTitleEvent')}
              value={draft.title}
              disabled={isLocked}
              onInput={(event) => setField({ title: inputValue(event) })}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void save()
              }}
            />
            {error?.field === 'title' && <span class="err">{error.text}</span>}
          </div>

          {state.mail && (
            <MailFinds
              mail={state.mail}
              draft={draft}
              context={context}
              onChoose={panel.chooseFind}
            />
          )}

          {field(
            'calendar',
            t('panelCalendar'),
            <div class="calsel" style={{ '--c': ownCalendar?.color ?? DEFAULT_COLOR }}>
              <span class="dot" />
              <select
                id="lk-calendar"
                data-f="calendar"
                value={draft.calendarId}
                disabled={isLocked}
                onChange={(event) => setField({ calendarId: inputValue(event) })}
              >
                {listed.map((candidate) => (
                  <option key={candidate.id} value={candidate.id}>
                    {calendarLabel(candidate, t)}
                  </option>
                ))}
              </select>
            </div>,
          )}

          {isWholeSeries && (
            <div class="dayp" data-note="series">
              <Icon name="repeat" />
              {t('panelWholeSeries')}
            </div>
          )}

          {booking ? (
            <BookTimes open={times.open} booked={times.booked} />
          ) : isTask ? (
            <div class="fld">
              <span class="lb">{t('panelDue')}</span>
              <div class="frow">
                {startButton}
                {isTimed && draft.startMs !== null && (
                  <>
                    {timeInput('startTime', t('panelTime'), draft.startMs, withStartMinute)}
                    <select
                      data-f="estimate"
                      aria-label={t('panelEstimate')}
                      value={draft.estimateMinutes}
                      disabled={isLocked}
                      onChange={(event) => {
                        const minutes = Number(inputValue(event))
                        set((current) => withEstimate(current, minutes))
                      }}
                    >
                      {estimateChoices(draft.estimateMinutes).map((minutes) => (
                        <option key={minutes} value={minutes}>
                          {formatDuration(minutes)}
                        </option>
                      ))}
                    </select>
                  </>
                )}
              </div>
              <div class="frow wide">
                {check('allDay', t('panelAllDay'), draft.isAllDay, !hasDate)}
                {check('noDate', t('panelNoDate'), !hasDate, false)}
              </div>
            </div>
          ) : (
            <div class="fld">
              <span class="lb">{t('panelTime')}</span>
              <div class="frow">
                {startButton}
                {draft.startMs !== null &&
                  draft.endMs !== null &&
                  (draft.isAllDay ? (
                    <>
                      <span class="muted">{t('panelUntil')}</span>
                      {dateButton('end', Math.max(draft.startMs, draft.endMs - 1), '')}
                    </>
                  ) : (
                    <>
                      {timeInput('startTime', t('panelFrom'), draft.startMs, withStartMinute)}
                      <span class="muted">{t('panelUntil')}</span>
                      {timeInput('endTime', t('panelTo'), draft.endMs, withEndMinute)}
                    </>
                  ))}
              </div>
              {check('allDay', t('panelAllDay'), draft.isAllDay, !hasDate)}
            </div>
          )}

          {hasDate && !isLocked && !booking && (
            <div class="fld">
              <span class="lb">{t('panelShift')}</span>
              <div class="frow">
                {SHIFT_KEYS.map((key) => (
                  <button
                    key={key}
                    type="button"
                    class="btn sm"
                    data-shift={key}
                    onClick={() => set((current) => shifted(current, key, context.nowMs))}
                  >
                    {shiftLabel(key, null, t)}
                  </button>
                ))}
                {!isTask && areas && (
                  <button
                    type="button"
                    class="btn sm"
                    data-act="find-time"
                    onClick={() => {
                      // Das Feld schliesst: Was nicht gespeichert ist, ginge verloren
                      if (isBegunBesidesTime(draft, state.origin)) return setFindBlocked(true)
                      const minutes = isTimed
                        ? ((draft.endMs ?? 0) - (draft.startMs ?? 0)) / MINUTE_MS
                        : null
                      panel.close()
                      areas.findTime(draft.startMs, minutes)
                    }}
                  >
                    <Icon name="search" />
                    {t('panelFindTime')}
                  </button>
                )}
              </div>
              {isFindBlocked && isBegunBesidesTime(draft, state.origin) && (
                <span class="muted small" data-note="find-unsaved" role="status">
                  {t('panelFindUnsaved')}
                </span>
              )}
            </div>
          )}
          {overlaps.length > 0 && (
            <div class="dayp warn" role="status">
              {t(
                'panelOverlap',
                overlaps
                  .map(
                    ({ title, startMs, endMs }) =>
                      `${title} (${formatTime(startMs ?? 0)}–${formatTime(endMs ?? 0)})`,
                  )
                  .join(', '),
              )}
            </div>
          )}

          {field(
            'reminder',
            t('panelReminder'),
            <select
              id="lk-reminder"
              data-f="reminder"
              value={draft.reminderMinutes ?? ''}
              disabled={isLocked || !hasDate}
              onChange={(event) => {
                const value = inputValue(event)
                setField({ reminderMinutes: value === '' ? null : Number(value) })
              }}
            >
              <option value="">{t('reminderNone')}</option>
              {reminderChoices(draft.reminderMinutes).map((minutes) => (
                <option key={minutes} value={minutes}>
                  {reminderLabel(minutes, t)}
                </option>
              ))}
            </select>,
          )}

          {!booking &&
            field(
              'repeat',
              t('panelRepeat'),
              <>
                <button
                  type="button"
                  class="btn rptb"
                  id="lk-repeat"
                  data-f="repeat"
                  aria-haspopup="dialog"
                  title={t('repeatDialogOpen')}
                  disabled={isLocked || !hasDate}
                  onClick={() => setRepeating(true)}
                >
                  {draft.isRepeatKept
                    ? t('repeatCustom')
                    : describeRule(hasDate ? draft.repeatRule : null, repeatStartMs, t)}
                </button>
                {isSeriesReplaced && (
                  <span class="muted small" data-note="repeat-series">
                    {t('panelRepeatSeries')}
                  </span>
                )}
              </>,
            )}

          {!isTask && (
            <>
              {field(
                'location',
                t('panelLocation'),
                <PlaceField
                  value={draft.location}
                  disabled={isLocked}
                  onChange={(location) => setField({ location })}
                />,
              )}
              {field(
                'attendees',
                t('panelAttendees'),
                <>
                  <input
                    ref={attendeesInput}
                    id="lk-attendees"
                    type="text"
                    data-f="attendees"
                    aria-invalid={error?.field === 'attendees'}
                    placeholder={t('panelAttendeesNone')}
                    value={draft.attendees}
                    disabled={isLocked || item?.isInvitation}
                    onInput={(event) => setField({ attendees: inputValue(event) })}
                  />
                  {error?.field === 'attendees' && <span class="err">{error.text}</span>}
                  {hasNoSender && (
                    <span class="muted small" data-note="no-sender">
                      {t('panelNoSender', ownCalendar?.name ?? '')}
                    </span>
                  )}
                </>,
              )}
            </>
          )}

          {field(
            'description',
            t(draft.mail ? 'panelOwnNote' : 'panelDescription'),
            <Description
              key={operation}
              id="lk-description"
              html={descriptionHtml(base)}
              loadKey={[base.descriptionHtml, base.descriptionText].join('\n')}
              draftHtml={descriptionHtml(draft)}
              label={t(draft.mail ? 'panelOwnNote' : 'panelDescription')}
              placeholder={t('panelDescriptionPlaceholder')}
              isLocked={isLocked}
              notice={isReplaced ? t('panelDescriptionReplaced') : null}
              onChange={(content) =>
                setField({
                  descriptionHtml: content ? content.html : base.descriptionHtml,
                  descriptionText: content ? content.text : base.descriptionText,
                })
              }
            />,
          )}

          <MailSection
            draft={draft}
            source={state.mail?.source ?? null}
            level={excerptChoice(ownCalendar, settings.excerptLevels)}
            isLocked={isLocked}
            onChange={(mail) => setField({ mail })}
          />
          {item?.type === 'task' && isTask && !isLocked && (
            <AssignSection
              item={item}
              isUnsaved={isUnsaved(draft)}
              onAssign={() => setAssigning(true)}
              onAnswered={() =>
                void actions.change(item, { waiting: null }, t('toastAnswered', item.title))
              }
            />
          )}
        </div>

        <div class={`pf${isLinkedTab ? ' off' : ''}`}>
          {isLocked ? (
            <button type="button" class="btn" data-act="close-foot" onClick={panel.close}>
              {t('buttonClose')}
            </button>
          ) : (
            <>
              <button
                type="button"
                class="btn pri"
                data-act="save"
                disabled={booking !== null && times.open.length === 0}
                onClick={() => void save()}
              >
                {!booking
                  ? t('buttonSave')
                  : times.open.length === 1
                    ? t('bookSaveOne')
                    : t('bookSaveMany', times.open.length)}
              </button>
              <button type="button" class="btn" data-act="cancel" onClick={panel.close}>
                {t('buttonCancel')}
              </button>
              {/* Was nur ein gespeicherter Eintrag kann, steht rechts und bleibt beisammen */}
              {item && (
                <div class="pfr">
                  <button
                    type="button"
                    class="btn"
                    data-act="duplicate"
                    title={t('buttonDuplicateHint')}
                    onClick={panel.duplicate}
                  >
                    {t('buttonDuplicate')}
                  </button>
                  {item.type === 'task' && draft.type === 'task' && (
                    <button
                      type="button"
                      class="btn"
                      data-act="done"
                      onClick={() => void save(true)}
                    >
                      <Icon name="check" />
                      {t(item.isCompleted ? 'taskReopen' : 'taskDone')}
                    </button>
                  )}
                  <button
                    type="button"
                    class="btn dng ic"
                    data-act="delete"
                    aria-label={t('buttonDelete')}
                    title={t('buttonDelete')}
                    onClick={() => void finish(linked.removeAsked)}
                  >
                    <Icon name="trash" />
                  </button>
                </div>
              )}
            </>
          )}
        </div>
        {grip}
      </aside>
      {picking && (
        <WhenPicker
          item={draftAsItem(draft)}
          mode={picking === 'start' ? 'choose' : 'end'}
          initialView={picking === 'start' ? panel.pickView : 'month'}
          initialDayMs={draft.startMs ?? context.nowMs}
          filter={filter}
          onClose={() => setPicking(null)}
          onPick={onPick}
          {...(picking === 'start' && { onViewChange: panel.setPickView })}
        />
      )}
      {isRepeating && (
        <RepeatDialog
          rule={draft.repeatRule}
          isKept={draft.isRepeatKept}
          startMs={repeatStartMs}
          onApply={(repeatRule) => {
            setRepeating(false)
            setField({ repeatRule, isRepeatKept: false })
          }}
          onClose={() => setRepeating(false)}
        />
      )}
      {isAssigning && item && <AssignDialog item={item} onClose={() => setAssigning(false)} />}
    </>
  )
}
