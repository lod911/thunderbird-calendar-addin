// Was eine neue Aktion an den Meldungen ändert, die noch stehen: «Rückgängig» gibt es nur, solange
// nichts Späteres denselben Eintrag berührt, und ein Fehler geht, sobald es zu seinem Vorgang eine
// neue Meldung gibt.

export interface AboutMessage {
  /** Schlüssel der Einträge und Vorgänge, von denen die Meldung handelt; leer: ohne Bezug */
  about: string[]
  isError: boolean
  undo?: (() => void) | undefined
  /** Eine bleibende Meldung: Sie geht nie von selbst */
  keep?: unknown
}

/** Nimmt den Meldungen zu diesen Einträgen «Rückgängig»; ihr Text bleibt stehen */
export function withoutUndo<T extends AboutMessage>(shown: T[], touched: string[]): T[] {
  return shown.map((message) =>
    message.undo && message.about.some((key) => touched.includes(key))
      ? { ...message, undo: undefined }
      : message,
  )
}

/**
 * Die Meldung einer Aktion, die fertig wird, nachdem eine spätere einige ihrer Einträge berührt
 * hat: ohne «Rückgängig». Von diesen Einträgen handelt eine Erfolgsmeldung nicht mehr, damit sie
 * der späteren Aktion weder «Rückgängig» noch ihren Fehler nimmt.
 */
export function withoutOvertaken<T extends AboutMessage>(message: T, overtaken: string[]): T {
  if (overtaken.length === 0) return message
  const about = message.isError
    ? message.about
    : message.about.filter((key) => !overtaken.includes(key))
  return { ...message, about, undo: undefined }
}

/** Merkt sich, in welcher Reihenfolge Einträge berührt wurden, auch solange noch keine Meldung steht */
export class WriteLog {
  private count = 0
  private readonly last = new Map<string, number>()

  /** Bei jedem Beginn eines Schreibens aufzurufen, bevor auf Thunderbird gewartet wird */
  note(keys: string[]): void {
    this.count += 1
    for (const key of keys) this.last.set(key, this.count)
  }

  now(): number {
    return this.count
  }

  isTouchedSince(key: string, mark: number): boolean {
    return (this.last.get(key) ?? 0) > mark
  }

  /** @param keys Die Einträge, die eine Aktion ändern wird, in der Fassung von jetzt */
  track(keys: string[]): OwnWrites {
    return new OwnWrites(this, keys)
  }
}

/** Trennt, was eine Aktion selbst schreibt, von dem, was währenddessen andere berühren */
export class OwnWrites {
  private readonly start: number
  private readonly marks = new Map<string, number>()
  private readonly lost = new Set<string>()

  constructor(
    private readonly log: WriteLog,
    keys: string[],
  ) {
    this.start = log.now()
    for (const key of keys) this.follow(key)
  }

  /** Auch dieser Eintrag gehört zur Aktion, etwa unter der neuen Kennung nach dem Umziehen */
  follow(key: string): void {
    if (!this.marks.has(key)) this.marks.set(key, this.start)
  }

  /** @param write Muss das Schreiben sofort beginnen: Was danach kommt, gilt als fremd */
  run<T>(keys: string[], write: () => Promise<T>): Promise<T> {
    for (const key of this.overtaken()) this.lost.add(key)
    const writing = write()
    for (const key of keys) this.marks.set(key, this.log.now())
    return writing
  }

  /** Die Einträge der Aktion, die seither eine andere berührt hat */
  overtaken(): string[] {
    return [...this.marks]
      .filter(([key, mark]) => this.lost.has(key) || this.log.isTouchedSince(key, mark))
      .map(([key]) => key)
  }
}

/** Setzt eine Meldung über die vorhandenen und räumt frühere Fehler zum selben Vorgang weg */
export function withAdded<T extends AboutMessage>(shown: T[], added: T): T[] {
  const settled = (added.isError ? shown : withoutUndo(shown, added.about)).flatMap((message) => {
    if (!message.isError || message.keep) return [message]
    const about = message.about.filter((key) => !added.about.includes(key))
    if (about.length === message.about.length) return [message]
    return about.length === 0 ? [] : [{ ...message, about, undo: undefined }]
  })
  return [added, ...settled]
}
