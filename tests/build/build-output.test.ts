import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'vite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

let outDir: string

beforeAll(async () => {
  outDir = mkdtempSync(join(tmpdir(), 'calendar-addin-build-'))
  await build({ logLevel: 'silent', build: { outDir } })
}, 30_000)

afterAll(() => {
  rmSync(outDir, { recursive: true, force: true })
})

const builtFile = (path: string) => join(outDir, path)

describe('Build-Ergebnis', () => {
  it('enthält manifest.json und die deutschen UI-Texte', () => {
    expect(existsSync(builtFile('manifest.json'))).toBe(true)
    expect(existsSync(builtFile('_locales/de/messages.json'))).toBe(true)
  })

  it('enthält jede Datei, auf die das Manifest verweist', () => {
    const manifest = JSON.parse(readFileSync(builtFile('manifest.json'), 'utf8')) as {
      icons: Record<string, string>
      background: { scripts: string[] }
    }
    const referenced = [...Object.values(manifest.icons), ...manifest.background.scripts]
    for (const path of referenced) {
      expect(existsSync(builtFile(path)), path).toBe(true)
    }
  })

  it('enthält Schema und Skript jedes Experiments', () => {
    const { experiment_apis } = JSON.parse(readFileSync(builtFile('manifest.json'), 'utf8')) as {
      experiment_apis: Record<string, { schema: string; parent: { script: string } }>
    }
    for (const { schema, parent } of Object.values(experiment_apis)) {
      expect(existsSync(builtFile(schema)), schema).toBe(true)
      expect(existsSync(builtFile(parent.script)), parent.script).toBe(true)
    }
  })

  it('enthält die Seite des Kalender-Tabs', () => {
    expect(existsSync(builtFile('calendar/calendar.html'))).toBe(true)
  })

  it('gibt dem Kalender-Tab das Symbol des Add-ins', () => {
    const page = readFileSync(builtFile('calendar/calendar.html'), 'utf8')
    const icon = /<link rel="icon" type="image\/svg\+xml" href="\/([^"]+)"/.exec(page)?.[1]

    expect(icon).toMatch(/^assets\/icon[^/]*\.svg$/)
    expect(readFileSync(builtFile(icon ?? ''), 'utf8')).toBe(
      readFileSync(builtFile('assets/icon.svg'), 'utf8'),
    )
  })

  it('enthält die Seite des Tabs der Aufgaben mit ihrem eigenen Symbol', () => {
    const page = readFileSync(builtFile('calendar/tasks.html'), 'utf8')
    const icon = /<link rel="icon" type="image\/svg\+xml" href="\/([^"]+)"/.exec(page)?.[1]

    expect(page).toContain('data-page="tasks"')
    expect(icon).toMatch(/^assets\/tasks[^/]*\.svg$/)
    expect(readFileSync(builtFile(icon ?? ''), 'utf8')).toBe(
      readFileSync(builtFile('assets/tasks.svg'), 'utf8'),
    )
  })

  it('enthält Lizenz und Urhebervermerk', () => {
    expect(readFileSync(builtFile('LICENSE'), 'utf8')).toContain('GNU GENERAL PUBLIC LICENSE')
    expect(readFileSync(builtFile('NOTICE'), 'utf8')).toContain('Copyright (C) 2026 Li.O.')
  })

  it('übernimmt keine Platzhalter- oder Testdateien', () => {
    expect(existsSync(builtFile('assets/.gitkeep'))).toBe(false)
    expect(existsSync(builtFile('manifest.test.ts'))).toBe(false)
  })
})
