// Ein kleiner CalDAV-Server auf 127.0.0.1 für die Prüfungen: gerade so viel, wie Thunderbird für
// einen Kalender braucht (Eigenschaften, Liste, Abrufen, Schreiben, Löschen).
import http from 'node:http'
import type { AddressInfo } from 'node:net'

const CALENDAR = '/kalender/arbeit/'
const NAMESPACES =
  'xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav" xmlns:CS="http://calendarserver.org/ns/"'

const escapeXml = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

export class CaldavServer {
  /** Gespeicherte Einträge: Pfad auf dem Server → Kalendertext und Stand */
  readonly items = new Map<string, { ics: string; version: number }>()
  private version = 1
  /** So viele Schreibzugriffe gelingen noch; danach lehnt der Server ab */
  writesLeft = Number.POSITIVE_INFINITY

  private constructor(private readonly server: http.Server) {}

  static async start(): Promise<CaldavServer> {
    const server = http.createServer()
    const caldav = new CaldavServer(server)
    server.on('request', (request, response) => {
      const chunks: Buffer[] = []
      request.on('data', (chunk: Buffer) => chunks.push(chunk))
      request.on('end', () => {
        const [status, body, headers] = caldav.answer(
          request.method ?? '',
          new URL(request.url ?? '/', 'http://127.0.0.1').pathname,
          Buffer.concat(chunks).toString('utf8'),
          request.headers.depth === '1',
        )
        response.writeHead(status, { DAV: '1, calendar-access', ...headers })
        response.end(body)
      })
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    return caldav
  }

  get url(): string {
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}${CALENDAR}`
  }

  /** Was auf dem Server steht, als Kalendertexte */
  texts(): string[] {
    return [...this.items.values()].map(({ ics }) => ics)
  }

  put(name: string, ics: string): void {
    this.version += 1
    this.items.set(`${CALENDAR}${name}.ics`, { ics, version: this.version })
  }

  stop(): Promise<void> {
    this.server.closeAllConnections()
    return new Promise((resolve) => this.server.close(() => resolve()))
  }

  private answer(
    method: string,
    path: string,
    body: string,
    isDeep: boolean,
  ): [number, string, Record<string, string>] {
    const xml = { 'Content-Type': 'application/xml; charset=utf-8' }
    const stored = this.items.get(path)
    switch (method) {
      case 'OPTIONS':
        return [200, '', { Allow: 'OPTIONS, GET, PUT, DELETE, PROPFIND, REPORT' }]
      case 'PROPFIND':
        return [207, this.multistatus([this.calendar(), ...(isDeep ? this.list(false) : [])]), xml]
      case 'REPORT': {
        const wanted = [...body.matchAll(/<(?:\w+:)?href>([^<]*)</g)].map(([, href]) =>
          decodeURIComponent(href ?? ''),
        )
        return [207, this.multistatus(this.list(true, wanted)), xml]
      }
      case 'GET':
        return stored ? [200, stored.ics, { 'Content-Type': 'text/calendar' }] : [404, '', {}]
      case 'PUT':
        if (this.writesLeft <= 0) return [403, '', {}]
        this.writesLeft -= 1
        this.version += 1
        this.items.set(path, { ics: body, version: this.version })
        return [stored ? 204 : 201, '', { ETag: `"${this.version}"` }]
      case 'DELETE':
        this.version += 1
        return [this.items.delete(path) ? 204 : 404, '', {}]
      default:
        return [405, '', {}]
    }
  }

  private multistatus(responses: string[]): string {
    return `<?xml version="1.0" encoding="utf-8"?><D:multistatus ${NAMESPACES}>${responses.join('')}</D:multistatus>`
  }

  private response(href: string, props: string): string {
    return `<D:response><D:href>${href}</D:href><D:propstat><D:prop>${props}</D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>`
  }

  private calendar(): string {
    return this.response(
      CALENDAR,
      `<D:resourcetype><D:collection/><C:calendar/></D:resourcetype>
       <D:current-user-privilege-set><D:privilege><D:all/></D:privilege><D:privilege><D:write/></D:privilege><D:privilege><D:read/></D:privilege></D:current-user-privilege-set>
       <C:supported-calendar-component-set><C:comp name="VEVENT"/><C:comp name="VTODO"/></C:supported-calendar-component-set>
       <CS:getctag>${this.version}</CS:getctag>`,
    )
  }

  private list(withData: boolean, wanted?: string[]): string[] {
    return [...this.items]
      .filter(([href]) => !wanted || wanted.includes(href))
      .map(([href, { ics, version }]) =>
        this.response(
          encodeURI(href),
          `<D:resourcetype/><D:getcontenttype>text/calendar; component=vevent</D:getcontenttype><D:getetag>"${version}"</D:getetag>${
            withData ? `<C:calendar-data>${escapeXml(ics)}</C:calendar-data>` : ''
          }`,
        ),
      )
  }
}
