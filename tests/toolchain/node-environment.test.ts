import { describe, expect, it } from 'vitest'

// Sichert ab, dass Logik-Tests in reinem Node laufen (ohne DOM-Nachbildung)
describe('Node-Testumgebung', () => {
  it('läuft in Node ohne window und document', () => {
    expect(typeof process.versions.node).toBe('string')
    expect(typeof globalThis.window).toBe('undefined')
    expect(typeof globalThis.document).toBe('undefined')
  })
})
