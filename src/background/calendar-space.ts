/** Name des Knopfs in der Bereichsleiste; Thunderbird erlaubt nur Buchstaben, Ziffern und «_» */
export const CALENDAR_SPACE = 'linus_kalender'
export const CALENDAR_PAGE = 'calendar/calendar.html'
/** Der zweite Knopf: der Tab «Linus-Aufgaben» mit der Tabelle aller Aufgaben */
export const TASKS_SPACE = 'linus_aufgaben'
export const TASKS_PAGE = 'calendar/tasks.html'

/** Der Teil von `messenger.spaces`, den das Add-in braucht */
export interface SpacesApi {
  query(info: { name?: string; isSelfOwned?: boolean }): Promise<{ id: number }[]>
  create(
    name: string,
    defaultUrl: string,
    button: { title: string; defaultIcons: string },
  ): Promise<{ id: number }>
}

async function ensureSpace(
  spaces: SpacesApi,
  name: string,
  page: string,
  button: { title: string; defaultIcons: string },
): Promise<number> {
  const [existing] = await spaces.query({ name, isSelfOwned: true })
  if (existing) return existing.id
  return (await spaces.create(name, page, button)).id
}

/**
 * Sorgt für den Knopf, der den Kalender-Tab öffnet. Thunderbird zeigt je Fenster einen Tab und
 * holt ihn bei einem weiteren Klick nach vorn.
 */
export const ensureCalendarSpace = (spaces: SpacesApi, title: string): Promise<number> =>
  ensureSpace(spaces, CALENDAR_SPACE, CALENDAR_PAGE, { title, defaultIcons: 'assets/icon.svg' })

/** Sorgt für den Knopf, der den Tab «Linus-Aufgaben» öffnet */
export const ensureTasksSpace = (spaces: SpacesApi, title: string): Promise<number> =>
  ensureSpace(spaces, TASKS_SPACE, TASKS_PAGE, { title, defaultIcons: 'assets/tasks.svg' })

export interface SpaceButtonsApi {
  createCalendar(): Promise<number>
  createTasks(): Promise<number>
  /** Der Knopf «Linus-Aufgaben» fehlt; gemeldet wird das nur einmal */
  warn(error: unknown): void
}

/**
 * Beide Knöpfe, jeder nur einmal angelegt. Scheitert das Anlegen, versucht es der nächste Wunsch
 * neu.
 */
export function createSpaceButtons(api: SpaceButtonsApi) {
  let calendarId: Promise<number> | undefined
  let tasksId: Promise<number> | undefined
  let hasWarned = false

  const calendar = () => {
    calendarId ??= api.createCalendar().catch((error: unknown) => {
      calendarId = undefined
      throw error
    })
    return calendarId
  }
  // Der Reihe nach: So setzt Thunderbird «Linus-Kalender» vor «Linus-Aufgaben» ein
  const tasks = () => {
    tasksId ??= calendar()
      .then(() => api.createTasks())
      .catch((error: unknown) => {
        tasksId = undefined
        if (!hasWarned) api.warn(error)
        hasWarned = true
        throw error
      })
    return tasksId
  }
  /** Fertig, sobald beide stehen; ohne «Linus-Aufgaben» öffnet der Kalender trotzdem */
  const ready = async (): Promise<void> => {
    const tasksSettled = tasks().catch(() => {})
    await calendar()
    await tasksSettled
  }
  return { calendar, tasks, ready }
}
