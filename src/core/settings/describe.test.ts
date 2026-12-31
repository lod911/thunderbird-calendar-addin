import { describe, expect, it } from 'vitest'
import { calendar } from '../../../tests/support/items'
import { t } from '../../../tests/support/texts'
import { KEPT_COLOR } from '../color/ink'
import type { TakeoverState } from '../takeover/state'
import type { SettingField, SettingSection } from './conversation'
import { type DescribeContext, describeSettings, withSetting } from './describe'
import { DEFAULT_SETTINGS, parseSettings, type Settings } from './settings'

/** Dienstag, 12. Januar 2027 */
const NOW = new Date(2027, 0, 12, 9, 40).getTime()
const FAILED: TakeoverState = { isTakenOver: false, missing: ['tabmail.openTab'], total: 15 }
const TEAM = calendar({ id: 'team', name: 'Team', type: 'caldav' })

const context = (fields: Partial<DescribeContext> = {}): DescribeContext => ({
  t,
  nowMs: NOW,
  calendars: [calendar()],
  takeover: null,
  ...fields,
})
const settingsWith = (fields: Partial<Settings> = {}): Settings => ({
  ...DEFAULT_SETTINGS,
  ...fields,
})
const fieldsOf = (sections: SettingSection[]): SettingField[] =>
  sections.flatMap((section) => section.fields)
const fieldOf = (key: string, settings = DEFAULT_SETTINGS, where = context()): SettingField => {
  const field = fieldsOf(describeSettings(settings, where)).find(
    (candidate) => candidate.key === key,
  )
  if (!field) throw new Error(`Feld ${key} fehlt`)
  return field
}
const labels = (field: SettingField): string[] =>
  field.kind === 'select' ? field.options.map((option) => option.label) : []

describe('Linus-Kalender beschreibt seine Einstellungen', () => {
  it('nennt die Abschnitte des eigenen Dialogs, je mit ihren Feldern in dessen Reihenfolge', () => {
    const sections = describeSettings(DEFAULT_SETTINGS, context({ calendars: [calendar(), TEAM] }))

    expect(
      sections.map(({ id, title, fields }) => [id, title, fields.map(({ key }) => key)]),
    ).toEqual([
      [
        'general',
        'Allgemein',
        ['startArea', 'startView', 'toastSeconds', 'keptToastColor', 'oldTasksTab', 'showOld'],
      ],
      [
        'views',
        'Ansichten',
        [
          'weekShows',
          'dayColumnsShows',
          'todayColor',
          'todayOpacity',
          'completedShown',
          'tasksInViews',
          'dayMonthName',
          'miniWeekNumbers',
        ],
      ],
      [
        'newItems',
        'Neue Einträge',
        ['defaultReminder', 'newEventStart', 'newTaskStart', 'placesOnline'],
      ],
      [
        'findTime',
        'Zeit finden',
        [
          'findTimeDuration',
          'findTimeFrom',
          'findTimeTo',
          'findTimeDateFormat',
          'findTimeView',
          'findTimeStartOnly',
          'findTimeOutput',
        ],
      ],
      ['mail', 'Aus der Mail', ['excerpt:team']],
    ])
  })

  it('beschreibt eine Auswahl mit Wert und Beschriftungen', () => {
    expect(fieldOf('startArea')).toEqual({
      key: 'startArea',
      kind: 'select',
      label: 'Startbereich',
      value: 'plan',
      options: [
        { value: 'plan', label: 'Planen' },
        { value: 'findTime', label: 'Zeit finden' },
        { value: 'today', label: 'Heute' },
      ],
    })
  })

  it('beschreibt, wohin Thunderbirds alter Aufgaben-Tab führt (K12.7)', () => {
    expect(fieldOf('oldTasksTab')).toEqual({
      key: 'oldTasksTab',
      kind: 'select',
      label: 'Thunderbirds alter Aufgaben-Tab führt zu',
      value: 'plan',
      options: [
        { value: 'plan', label: 'Linus-Kalender (Planen)' },
        { value: 'tasks', label: 'Linus-Aufgaben' },
      ],
    })
    expect(fieldOf('oldTasksTab', settingsWith({ oldTasksTab: 'tasks' }))).toMatchObject({
      value: 'tasks',
    })
  })

  it('schickt Zahlen als Text', () => {
    const toast = fieldOf('toastSeconds', settingsWith({ toastSeconds: 10 }))

    expect(toast).toMatchObject({ kind: 'select', value: '10' })
    expect(toast.kind === 'select' && toast.options[0]).toEqual({ value: '3', label: '3 Sekunden' })
    expect(fieldOf('todayOpacity')).toMatchObject({ value: '40' })
    expect(fieldOf('findTimeDuration')).toMatchObject({ value: '60' })
  })

  it('nennt «Keine» bei der Erinnerung und «Ganztägig» bei der Startzeit als eigene Werte', () => {
    expect(fieldOf('defaultReminder', settingsWith({ defaultReminder: null }))).toMatchObject({
      value: 'none',
    })
    expect(labels(fieldOf('defaultReminder'))[0]).toBe('Keine')
    expect(fieldOf('defaultReminder')).toMatchObject({ value: '30' })
    expect(fieldOf('newEventStart')).toMatchObject({ value: 'allDay' })
    expect(fieldOf('newTaskStart')).toMatchObject({ value: '480' })
    expect(labels(fieldOf('newTaskStart')).slice(0, 2)).toEqual(['Ganztägig', '06:00'])
  })

  it('beschreibt «Zeit finden: Tag» als zwei Auswahlen mit eigenem Namen', () => {
    const from = fieldOf('findTimeFrom')
    const to = fieldOf('findTimeTo')

    expect([from.label, to.label]).toEqual(['Zeit finden: Tag beginnt', 'Zeit finden: Tag endet'])
    expect([from, to]).toMatchObject([{ value: '480' }, { value: '1020' }])
    expect(labels(from).at(0)).toBe('05:00')
    expect(labels(to).at(-1)).toBe('23:00')
  })

  it('zeigt bei den Datumsformaten der Tabelle den heutigen Tag als Beispiel', () => {
    const format = fieldOf('findTimeDateFormat')

    expect(format).toMatchObject({ kind: 'select', value: 'shortMonth' })
    expect(labels(format)).toHaveLength(5)
    expect(labels(format).every((label) => label.includes('12'))).toBe(true)
  })

  it('beschreibt Startansicht, «Nur Startzeit» und Ausgabe von «Zeit finden» (K13.3)', () => {
    expect(fieldOf('findTimeView')).toEqual({
      key: 'findTimeView',
      kind: 'select',
      label: 'Zeit finden: Startansicht',
      value: 'week',
      options: [
        { value: 'day', label: 'Tag' },
        { value: 'week', label: 'Woche' },
        { value: 'month', label: 'Monat' },
      ],
    })
    expect(fieldOf('findTimeStartOnly')).toEqual({
      key: 'findTimeStartOnly',
      kind: 'select',
      label: 'Zeit finden: Nur Startzeit',
      tip: t('settingsFindStartOnlyTip'),
      value: 'month',
      options: [
        { value: 'never', label: 'Nie' },
        { value: 'month', label: 'Nur in der Monatsansicht' },
        { value: 'always', label: 'In allen Ansichten' },
      ],
    })
    expect(fieldOf('findTimeOutput')).toEqual({
      key: 'findTimeOutput',
      kind: 'select',
      label: 'Zeit finden: Vorschläge ausgeben als',
      tip: t('settingsFindOutputTip'),
      value: 'table',
      options: [
        { value: 'table', label: 'Tabelle' },
        { value: 'list', label: 'Liste' },
      ],
    })
  })

  it('beschreibt Haken, mit Hinweis wo der Dialog einen zeigt', () => {
    expect(fieldOf('completedShown')).toEqual({
      key: 'completedShown',
      kind: 'check',
      label: 'Erledigte Aufgaben in den Ansichten zeigen',
      value: false,
    })
    expect(fieldOf('tasksInViews')).toMatchObject({ kind: 'check', value: true })
    expect(fieldOf('tasksInViews').hint).toBe(t('settingsTasksInViewsHint'))
    expect(fieldOf('placesOnline').hint).toBe(t('settingsPlacesOnlineHint'))
  })

  it('beschreibt Datum mit Monatsname und Kalenderwoche links als Haken, beide an (K15.1)', () => {
    expect(fieldOf('dayMonthName')).toEqual({
      key: 'dayMonthName',
      kind: 'check',
      label: 'Kalendertag mit Monatsname anzeigen',
      hint: t('settingsDayMonthNameHint'),
      value: true,
    })
    expect(fieldOf('miniWeekNumbers')).toEqual({
      key: 'miniWeekNumbers',
      kind: 'check',
      label: 'Kalenderwoche in der Monatsanzeige links anzeigen',
      value: true,
    })
  })

  it('beschreibt die Farbe der Meldung «noch nicht gespeichert»; ohne eigene Wahl zeigt das Feld die Vorgabe (K17.4)', () => {
    expect(fieldOf('keptToastColor')).toEqual({
      key: 'keptToastColor',
      kind: 'color',
      label: 'Meldung «noch nicht gespeichert»: Farbe',
      value: '',
      fallback: KEPT_COLOR,
    })
    expect(fieldOf('keptToastColor', settingsWith({ keptToastColor: '#1f6feb' }))).toMatchObject({
      value: '#1f6feb',
      fallback: KEPT_COLOR,
    })
  })

  it('lässt für Woche und Tagesspalten wählen, wo heute steht; die Einzelheiten stehen im Tooltip', () => {
    const options = [
      { value: 'center', label: 'Heute in der Mitte' },
      { value: 'left', label: 'Heute ganz links' },
      { value: 'monday', label: 'Mo bis So' },
    ]
    expect(fieldOf('weekShows')).toMatchObject({
      kind: 'select',
      label: 'Woche zeigt',
      value: 'center',
      options,
    })
    expect(fieldOf('dayColumnsShows')).toMatchObject({
      kind: 'select',
      label: 'Tagesspalten zeigen',
      value: 'center',
      options,
    })
    expect(fieldOf('weekShows', { ...DEFAULT_SETTINGS, weekShows: 'monday' })).toMatchObject({
      value: 'monday',
    })
    for (const key of ['weekShows', 'dayColumnsShows']) {
      const field = fieldOf(key)
      for (const { label } of options) expect(field.tip).toContain(`${label}:`)
      expect(field.hint).toBeUndefined()
    }
  })

  it('beschreibt die Farbe für heute als Farbfeld; ohne eigene Wahl ist der Wert leer', () => {
    expect(fieldOf('todayColor')).toEqual({
      key: 'todayColor',
      kind: 'color',
      label: 'Heutiger Tag: eigene Farbe',
      value: '',
    })
    expect(fieldOf('todayColor', settingsWith({ todayColor: '#ffe08a' }))).toMatchObject({
      value: '#ffe08a',
    })
  })

  describe('«Alles Alte wieder einblenden»', () => {
    it('ist ein Haken mit seinem Hinweis', () => {
      expect(fieldOf('showOld')).toEqual({
        key: 'showOld',
        kind: 'check',
        label: 'Alles Alte wieder einblenden',
        hint: t('settingsShowOldHint'),
        value: false,
      })
      expect(fieldOf('showOld', settingsWith({ showOld: true }))).toMatchObject({ value: true })
    })

    it('ist angehakt und gesperrt, wenn die Übernahme an Thunderbird scheiterte; der Hinweis sagt es', () => {
      const field = fieldOf('showOld', DEFAULT_SETTINGS, context({ takeover: FAILED }))

      expect(field).toMatchObject({ kind: 'check', value: true, disabled: true })
      expect(field.hint).toContain(t('settingsShowOldLocked'))
      expect(field.hint).toContain(t('settingsShowOldHint'))
    })

    it('ist nicht gesperrt, wenn das Alte ohnehin gewünscht ist oder die Übernahme gilt', () => {
      const wished = fieldOf(
        'showOld',
        settingsWith({ showOld: true }),
        context({ takeover: FAILED }),
      )
      const taken = fieldOf(
        'showOld',
        DEFAULT_SETTINGS,
        context({ takeover: { isTakenOver: true, missing: [], total: 15 } }),
      )

      expect(wished.disabled).toBeUndefined()
      expect(taken.disabled).toBeUndefined()
    })
  })

  describe('Auszug der Mail je Kalender', () => {
    const calendars = [
      calendar(),
      TEAM,
      calendar({ id: 'ferien', name: 'Ferien', type: 'ics', isReadOnly: true }),
      calendar({ id: 'kunde', name: 'Kunde', type: 'caldav' }),
    ]

    it('nennt je beschreibbarem Kalender auf einem Server eine Auswahl', () => {
      const [section] = describeSettings(
        settingsWith({ excerptLevels: { team: 'headers' } }),
        context({ calendars }),
      ).filter(({ id }) => id === 'mail')

      expect(section?.fields).toEqual([
        {
          key: 'excerpt:team',
          kind: 'select',
          label: 'Auszug der Mail: Team',
          value: 'headers',
          options: [
            { value: 'ask', label: 'Beim nächsten Mal fragen' },
            { value: 'full', label: 'Ganzer Text' },
            { value: 'headers', label: 'Nur Absender, Datum und Betreff' },
            { value: 'link', label: 'Nur der Verweis auf die Mail' },
          ],
        },
        expect.objectContaining({ key: 'excerpt:kunde', value: 'ask' }),
      ])
    })

    it('lässt den Abschnitt weg, solange es keinen solchen Kalender gibt', () => {
      const ids = describeSettings(DEFAULT_SETTINGS, context()).map(({ id }) => id)

      expect(ids).toEqual(['general', 'views', 'newItems', 'findTime'])
    })
  })
})

describe('Ein Wert aus dem Einstellungs-Gespräch', () => {
  const set = (key: unknown, value: unknown, settings = DEFAULT_SETTINGS, where = context()) =>
    withSetting(settings, where, key, value)

  it('setzt eine Auswahl', () => {
    expect(set('startArea', 'today')).toEqual(settingsWith({ startArea: 'today' }))
    expect(set('startView', 'last')?.startView).toBe('last')
    expect(set('findTimeDateFormat', 'numeric')?.findTimeDateFormat).toBe('numeric')
    expect(set('oldTasksTab', 'tasks')?.oldTasksTab).toBe('tasks')
    expect(set('oldTasksTab', 'irgendwo')).toBeNull()
  })

  it('nimmt für Woche und Tagesspalten nur eine Lage an, die zur Wahl steht', () => {
    expect(set('weekShows', 'monday')?.weekShows).toBe('monday')
    expect(set('dayColumnsShows', 'left')?.dayColumnsShows).toBe('left')
    expect(set('weekShows', 'left')?.dayColumnsShows).toBe('center')
    expect(set('weekShows', 'rechts')).toBeNull()
    expect(set('dayColumnsShows', 3)).toBeNull()
  })

  it('nimmt für «Zeit finden» nur an, was zur Wahl steht (K13.3)', () => {
    expect(set('findTimeView', 'day')?.findTimeView).toBe('day')
    expect(set('findTimeStartOnly', 'never')?.findTimeStartOnly).toBe('never')
    expect(set('findTimeOutput', 'list')?.findTimeOutput).toBe('list')
    expect(set('findTimeView', 'dayColumns')).toBeNull()
    expect(set('findTimeStartOnly', true)).toBeNull()
    expect(set('findTimeOutput', 'csv')).toBeNull()
  })

  it('schaltet Monatsname und Kalenderwoche je für sich aus (K15.1)', () => {
    expect(set('dayMonthName', false)).toEqual(settingsWith({ dayMonthName: false }))
    expect(set('miniWeekNumbers', false)).toEqual(settingsWith({ miniWeekNumbers: false }))
    expect(set('dayMonthName', 'false')).toBeNull()
    expect(set('miniWeekNumbers', 0)).toBeNull()
  })

  it('macht aus dem Text wieder die Zahl', () => {
    expect(set('toastSeconds', '10')?.toastSeconds).toBe(10)
    expect(set('todayOpacity', '100')?.todayOpacity).toBe(100)
    expect(set('findTimeDuration', '90')?.findTimeDuration).toBe(90)
    expect(set('findTimeFrom', '360')?.findTimeFrom).toBe(360)
    expect(set('findTimeTo', '1380')?.findTimeTo).toBe(1380)
  })

  it('kennt «Keine» und «Ganztägig»', () => {
    expect(set('defaultReminder', 'none')?.defaultReminder).toBeNull()
    expect(set('defaultReminder', '0')?.defaultReminder).toBe(0)
    expect(set('newTaskStart', 'allDay')?.newTaskStart).toBe('allDay')
    expect(set('newEventStart', '540')?.newEventStart).toBe(540)
  })

  it('setzt und löst einen Haken', () => {
    expect(set('completedShown', true)?.completedShown).toBe(true)
    expect(set('tasksInViews', false)?.tasksInViews).toBe(false)
    expect(set('showOld', true)?.showOld).toBe(true)
    expect(set('placesOnline', true)?.placesOnline).toBe(true)
  })

  it('setzt eine Farbe klein geschrieben und stellt mit leerem Wert die Vorgabe her', () => {
    expect(set('todayColor', '#FFE08A')?.todayColor).toBe('#ffe08a')
    expect(set('todayColor', '', settingsWith({ todayColor: '#ffe08a' }))).toEqual(DEFAULT_SETTINGS)
    expect(set('keptToastColor', '#1F6FEB')).toEqual(settingsWith({ keptToastColor: '#1f6feb' }))
    expect(set('keptToastColor', '', settingsWith({ keptToastColor: '#1f6feb' }))).toEqual(
      DEFAULT_SETTINGS,
    )
  })

  it('wählt die Stufe des Auszugs je Kalender und fragt wieder mit «ask»', () => {
    const where = context({ calendars: [calendar(), TEAM] })
    const chosen = set('excerpt:team', 'link', DEFAULT_SETTINGS, where)

    expect(chosen?.excerptLevels).toEqual({ team: 'link' })
    expect(
      set(
        'excerpt:team',
        'ask',
        settingsWith({ excerptLevels: { team: 'link', x: 'full' } }),
        where,
      )?.excerptLevels,
    ).toEqual({ x: 'full' })
  })

  it('ändert nichts bei einem unbekannten Schlüssel', () => {
    expect(set('unbekannt', true)).toBeNull()
    expect(set(undefined, true)).toBeNull()
    expect(set(7, '10')).toBeNull()
    // Gespeichert, aber nicht im Dialog zur Wahl: nicht von aussen zu setzen
    expect(set('hiddenCalendarIds', 'work')).toBeNull()
    expect(set('takeoverNoticed', true)).toBeNull()
    expect(set('sidebarShown', false)).toBeNull()
    expect(set('excerptLevels', 'full')).toBeNull()
  })

  it('ändert nichts bei einem Wert, der nicht zur Wahl steht', () => {
    expect(set('startArea', 'mond')).toBeNull()
    expect(set('toastSeconds', '4')).toBeNull()
    // Die Zahl selbst statt des Texts: Im Gespräch reisen Zahlen als Text
    expect(set('toastSeconds', 10)).toBeNull()
    expect(set('defaultReminder', null)).toBeNull()
    expect(set('findTimeFrom', '1020')).toBeNull()
    expect(set('completedShown', 'true')).toBeNull()
    expect(set('completedShown', 1)).toBeNull()
    expect(set('startArea', true)).toBeNull()
  })

  it('ändert nichts bei einer Farbe, die keine ist', () => {
    expect(set('todayColor', 'gelb')).toBeNull()
    expect(set('todayColor', '#ffe')).toBeNull()
    expect(set('todayColor', null)).toBeNull()
    expect(set('todayColor', true)).toBeNull()
    expect(set('keptToastColor', 'gelb')).toBeNull()
    expect(set('keptToastColor', null)).toBeNull()
  })

  it('ändert nichts am Auszug eines Kalenders, der nicht zur Wahl steht', () => {
    const where = context({ calendars: [calendar(), TEAM] })

    expect(set('excerpt:work', 'link', DEFAULT_SETTINGS, where)).toBeNull()
    expect(set('excerpt:weg', 'link', DEFAULT_SETTINGS, where)).toBeNull()
    expect(set('excerpt:team', 'alles', DEFAULT_SETTINGS, where)).toBeNull()
  })

  it('lässt den gesperrten Schalter der Übernahme, wie er ist', () => {
    expect(set('showOld', true, DEFAULT_SETTINGS, context({ takeover: FAILED }))).toBeNull()
    expect(set('showOld', false, DEFAULT_SETTINGS, context({ takeover: FAILED }))).toBeNull()
  })

  it('lässt alles andere unberührt', () => {
    const before = settingsWith({
      hiddenCalendarIds: ['privat'],
      defaultCalendarId: 'work',
      lastView: 'month',
      todayColor: '#ffe08a',
      excerptLevels: { team: 'headers' },
    })

    expect(set('toastSeconds', '7', before)).toEqual({ ...before, toastSeconds: 7 })
  })

  it('jeder angebotene Wert lässt sich setzen, übersteht das Speichern und steht danach in der Beschreibung', () => {
    const where = context({ calendars: [calendar(), TEAM] })
    const offered = fieldsOf(describeSettings(DEFAULT_SETTINGS, where)).flatMap(
      (field): [key: string, value: string | boolean][] =>
        field.kind === 'select'
          ? field.options.map((option) => [field.key, option.value])
          : field.kind === 'check'
            ? [
                [field.key, true],
                [field.key, false],
              ]
            : [
                [field.key, '#123abc'],
                [field.key, ''],
              ],
    )
    expect(offered.length).toBeGreaterThan(80)

    for (const [key, value] of offered) {
      const changed = withSetting(DEFAULT_SETTINGS, where, key, value)
      if (!changed) throw new Error(`${key} = ${String(value)} wurde abgelehnt`)
      // Was gespeichert wird, liest `parseSettings` beim nächsten Start unverändert
      expect(parseSettings(JSON.parse(JSON.stringify(changed))), `${key} = ${value}`).toEqual(
        changed,
      )
      expect(
        fieldsOf(describeSettings(changed, where)).find((field) => field.key === key)?.value,
        `${key} = ${value}`,
      ).toBe(value)
    }
  })
})
