// Minimaler Marionette-Client (Protokoll 3): Länge, Doppelpunkt, JSON-Paket.
// Befehle: [0, id, name, params] → Antwort: [1, id, fehler, ergebnis].
import net from 'node:net'

export type MarionetteContext = 'chrome' | 'content'

interface Pending {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
}

export class MarionetteError extends Error {}

export class Marionette {
  private buffer = Buffer.alloc(0)
  private nextId = 1
  private readonly pending = new Map<number, Pending>()
  private greeting: ((value: unknown) => void) | null = null
  browserVersion = ''

  private constructor(private readonly socket: net.Socket) {
    socket.on('data', (chunk) => this.onData(chunk))
    socket.on('close', () =>
      this.rejectAll(new MarionetteError('Verbindung zu Thunderbird getrennt')),
    )
  }

  static async connect(port: number, timeoutMs = 30_000): Promise<Marionette> {
    const deadline = Date.now() + timeoutMs
    for (;;) {
      try {
        const socket = await new Promise<net.Socket>((resolve, reject) => {
          const s = net.connect(port, '127.0.0.1')
          s.once('connect', () => resolve(s))
          s.once('error', reject)
        })
        const client = new Marionette(socket)
        await new Promise((resolve) => {
          client.greeting = resolve
        })
        const session = await client.send<{ capabilities: { browserVersion: string } }>(
          'WebDriver:NewSession',
          {
            capabilities: {},
          },
        )
        client.browserVersion = session.capabilities.browserVersion
        return client
      } catch (error) {
        if (Date.now() > deadline)
          throw new MarionetteError(`Marionette nicht erreichbar: ${String(error)}`)
        await new Promise((r) => setTimeout(r, 250))
      }
    }
  }

  send<T = unknown>(name: string, params: Record<string, unknown> = {}): Promise<T> {
    // Thunderbird ist beendet; auf eine Antwort würde man ewig warten
    if (this.socket.closed) {
      return Promise.reject(new MarionetteError('Keine Verbindung zu Thunderbird'))
    }
    const id = this.nextId++
    const body = Buffer.from(JSON.stringify([0, id, name, params]))
    this.socket.write(`${body.length}:`)
    this.socket.write(body)
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: (v) => resolve(v as T), reject })
    })
  }

  setContext(context: MarionetteContext): Promise<unknown> {
    return this.send('Marionette:SetContext', { value: context })
  }

  /** Führt einen asynchronen Skript-Körper aus; `arguments` enthält `args`. */
  async execute<T>(script: string, args: unknown[] = [], timeoutMs = 30_000): Promise<T> {
    await this.send('WebDriver:SetTimeouts', { script: timeoutMs })
    const wrapped = `return (async () => {\n${script}\n})()`
    const result = await this.send<{ value: T }>('WebDriver:ExecuteScript', {
      script: wrapped,
      args,
    })
    return result.value
  }

  async quit(): Promise<void> {
    await this.send('Marionette:Quit', { flags: ['eForceQuit'] }).catch(() => undefined)
    this.socket.end()
  }

  private onData(chunk: Buffer): void {
    this.buffer = Buffer.concat([this.buffer, chunk])
    for (;;) {
      const colon = this.buffer.indexOf(':')
      if (colon < 0) return
      const length = Number(this.buffer.subarray(0, colon).toString())
      if (this.buffer.length < colon + 1 + length) return
      const packet: unknown = JSON.parse(
        this.buffer.subarray(colon + 1, colon + 1 + length).toString(),
      )
      this.buffer = this.buffer.subarray(colon + 1 + length)
      this.dispatch(packet)
    }
  }

  private dispatch(packet: unknown): void {
    if (!Array.isArray(packet)) {
      this.greeting?.(packet)
      this.greeting = null
      return
    }
    const [, id, error, result] = packet as [
      number,
      number,
      { error: string; message: string } | null,
      unknown,
    ]
    const waiting = this.pending.get(id)
    if (!waiting) return
    this.pending.delete(id)
    if (error) waiting.reject(new MarionetteError(`${error.error}: ${error.message}`))
    else waiting.resolve(result)
  }

  private rejectAll(error: Error): void {
    for (const waiting of this.pending.values()) waiting.reject(error)
    this.pending.clear()
  }
}
