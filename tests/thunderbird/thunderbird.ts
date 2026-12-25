// Startet den lokal installierten Thunderbird headless mit einem Wegwerf-Profil
// und steuert ihn über Marionette. Das normale Profil des Benutzers bleibt unberührt.
import { type ChildProcess, spawn } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Marionette } from './marionette'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
// Nicht in /tmp: der Thunderbird-Snap sieht nur das eigene /tmp.
export const ARTIFACTS_DIR = path.join(ROOT, 'artifacts', 'thunderbird')
const PROFILES_DIR = path.join(ARTIFACTS_DIR, 'profiles')
const STALE_PROFILE_MS = 30 * 60_000
const PROFILE_TEMPLATE = path.join(ROOT, 'tests', 'thunderbird', 'profile', 'user.js')
export const ADDON_DIR = path.join(ROOT, 'dist')
export const ADDON_ID = 'calendar-addin@lod911'

export interface RunningThunderbird {
  marionette: Marionette
  version: string
  logFile: string
  profileDir: string
  hasExited(): boolean
  stop(): Promise<void>
}

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address ? address.port : 0
      server.close(() => resolve(port))
    })
  })
}

/**
 * Frisches Profil pro Lauf. Eigenes Verzeichnis je Lauf, damit eine hängengebliebene
 * Instanz (Profilsperre) den nächsten Lauf nicht blockiert. Entfernt werden nur veraltete
 * Profile, weil die Testdateien gleichzeitig laufen.
 */
function prepareProfile(port: number, existing?: string): string {
  // Alles andere steht seit dem ersten Lauf im Profil
  if (existing) return writePrefs(existing, port, '')
  fs.mkdirSync(PROFILES_DIR, { recursive: true })
  for (const name of fs.readdirSync(PROFILES_DIR)) {
    if (Date.now() - Number.parseInt(name, 10) < STALE_PROFILE_MS) continue
    fs.rmSync(path.join(PROFILES_DIR, name), { recursive: true, force: true })
  }
  const profileDir = path.join(PROFILES_DIR, `${Date.now()}-${process.pid}`)
  fs.mkdirSync(profileDir, { recursive: true })
  return writePrefs(profileDir, port, fs.readFileSync(PROFILE_TEMPLATE, 'utf8'))
}

function writePrefs(profileDir: string, port: number, prefs: string): string {
  fs.writeFileSync(
    path.join(profileDir, 'user.js'),
    `${prefs}\nuser_pref("marionette.port", ${port});\n`,
  )
  return profileDir
}

export interface StartOptions {
  /** Entwicklungs-Build aus dist/ temporär laden (Standard); false für Prüfungen der .xpi */
  loadDevBuild?: boolean
  /** Profil eines früheren Laufs weiterverwenden, für Prüfungen nach einem Neustart */
  profileDir?: string
  /** Ordner weiterer Add-ins, die daneben temporär geladen werden, z. B. ein Build von Linus-Mail */
  extraAddons?: string[]
}

export async function startThunderbird({
  loadDevBuild = true,
  profileDir: existingProfile,
  extraAddons = [],
}: StartOptions = {}): Promise<RunningThunderbird> {
  if (loadDevBuild && !fs.existsSync(path.join(ADDON_DIR, 'manifest.json'))) {
    throw new Error('dist/manifest.json fehlt – zuerst «npm run build» ausführen.')
  }
  const port = await freePort()
  const profileDir = prepareProfile(port, existingProfile)
  const logFile = path.join(profileDir, 'thunderbird.log')
  const log = fs.openSync(logFile, 'w')
  const binary = process.env.THUNDERBIRD_BIN ?? 'thunderbird'
  const child: ChildProcess = spawn(
    binary,
    ['--headless', '--marionette', '--no-remote', '--profile', profileDir],
    {
      env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1' },
      stdio: ['ignore', log, log],
    },
  )
  const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()))

  let marionette: Marionette | null = null
  const stop = async () => {
    await marionette?.quit()
    const timeout = new Promise<void>((resolve) => setTimeout(resolve, 15_000))
    await Promise.race([exited, timeout])
    if (child.exitCode === null) {
      try {
        child.kill()
      } catch {
        // Der Snap lässt sich nicht immer per Signal beenden; dann bleibt nur der Hinweis
      }
      console.warn(
        `Thunderbird (PID ${child.pid}) hat sich nicht beendet – bitte von Hand schliessen.`,
      )
    }
    fs.closeSync(log)
  }
  try {
    marionette = await Marionette.connect(port, 60_000)
    if (loadDevBuild) {
      await marionette.send('Addon:Install', { path: ADDON_DIR, temporary: true })
    }
    for (const addonDir of extraAddons) {
      await marionette.send('Addon:Install', { path: addonDir, temporary: true })
    }
    await marionette.setContext('chrome')
  } catch (error) {
    await stop()
    throw error
  }

  const hasExited = () => child.exitCode !== null
  return { marionette, version: marionette.browserVersion, logFile, profileDir, hasExited, stop }
}
