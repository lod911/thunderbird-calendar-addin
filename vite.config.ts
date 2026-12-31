import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import preact from '@preact/preset-vite'
import { playwright } from '@vitest/browser-playwright'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'
import { readLibraries } from './scripts/libraries.ts'

const src = (path: string) => fileURLToPath(new URL(`./src/${path}`, import.meta.url))

// Dateien, die Thunderbird direkt liest und die kein Skript importiert
const STATIC_ADDON_FILES = ['manifest.json', '_locales', 'assets', 'experiment']
// Liegen an der Wurzel des Repositories; die Lizenz verlangt sie in jeder Kopie, also auch im .xpi
const LEGAL_FILES = ['LICENSE', 'NOTICE']

function copyStaticAddonFiles(): Plugin {
  const srcRoot = src('')
  const collect = (path: string): string[] =>
    readdirSync(path, { withFileTypes: true, recursive: true })
      .filter((entry) => entry.isFile() && !entry.name.startsWith('.'))
      .map((entry) => join(entry.parentPath, entry.name))

  return {
    name: 'copy-static-addon-files',
    generateBundle() {
      for (const fileName of LEGAL_FILES) {
        const path = fileURLToPath(new URL(`./${fileName}`, import.meta.url))
        this.emitFile({ type: 'asset', fileName, source: readFileSync(path) })
      }
      for (const name of STATIC_ADDON_FILES) {
        const path = src(name)
        if (!existsSync(path)) continue
        for (const file of name.includes('.') ? [path] : collect(path)) {
          this.emitFile({
            type: 'asset',
            fileName: relative(srcRoot, file).replaceAll('\\', '/'),
            source: readFileSync(file),
          })
        }
      }
    },
  }
}

/** `import … from 'virtual:libraries'`: die verwendeten Pakete, immer passend zum Build */
function libraryList(): Plugin {
  const id = 'virtual:libraries'
  return {
    name: 'library-list',
    resolveId: (source) => (source === id ? `\0${id}` : null),
    load(resolved) {
      if (resolved !== `\0${id}`) return null
      return `export default ${JSON.stringify(readLibraries(fileURLToPath(new URL('.', import.meta.url))))}`
    },
  }
}

export default defineConfig({
  root: 'src',
  plugins: [preact(), copyStaticAddonFiles(), libraryList()],
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    // Sourcemaps: Fehler in der Thunderbird-Fehlerkonsole zeigen auf den TypeScript-Quelltext
    sourcemap: true,
    rolldownOptions: {
      input: {
        background: src('background/main.ts'),
        calendar: src('calendar/calendar.html'),
        // Der Tab «Linus-Aufgaben»: eigene Seite mit eigenem Symbol, dasselbe Skript
        tasks: src('calendar/tasks.html'),
        // Der Tab, den der Schraubenschlüssel der Add-on-Verwaltung öffnet: nur die Einstellungen
        settings: src('calendar/settings.html'),
      },
      output: {
        entryFileNames: '[name].js',
        chunkFileNames: 'chunks/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]',
      },
    },
  },
  test: {
    root: '.',
    projects: [
      {
        extends: true,
        test: {
          name: 'node',
          environment: 'node',
          include: ['{src,tests,scripts}/**/*.test.{ts,tsx}'],
          exclude: ['**/*.browser.test.{ts,tsx}', 'tests/thunderbird/**', 'node_modules/**'],
        },
      },
      {
        // Lokale Prüfungen im installierten Thunderbird (npm run test:tb), nicht in der CI.
        extends: true,
        test: {
          name: 'thunderbird',
          environment: 'node',
          include: ['tests/thunderbird/**/*.tb.test.ts'],
          testTimeout: 60_000,
          hookTimeout: 120_000,
          // Jede Datei startet ein eigenes Thunderbird mit eigenem Profil
          maxWorkers: '50%',
        },
      },
      {
        extends: true,
        test: {
          name: 'browser',
          include: ['{src,tests}/**/*.browser.test.{ts,tsx}'],
          browser: {
            enabled: true,
            provider: playwright(),
            headless: true,
            // Gross genug für den ganzen Kalender-Tab: Ziele unter dem Zeiger müssen sichtbar sein
            viewport: { width: 1400, height: 900 },
            instances: [{ browser: 'firefox' }],
          },
        },
      },
    ],
  },
})
