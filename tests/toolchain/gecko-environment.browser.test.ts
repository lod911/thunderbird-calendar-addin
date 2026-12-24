import { describe, expect, it } from 'vitest'

// Sichert ab, dass die Tests der Oberfläche in der echten Gecko-Engine laufen, wie in Thunderbird
describe('Browser-Testumgebung', () => {
  it('läuft in Firefox (Gecko)', () => {
    expect(navigator.userAgent).toMatch(/Gecko\/\d+ Firefox\/\d+/)
  })
})
