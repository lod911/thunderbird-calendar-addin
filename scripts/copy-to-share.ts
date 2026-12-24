// Kopiert den Build auf die Windows-Freigabe, damit das Entwicklungsprofil unter Windows
// das Add-in temporär laden kann. Schreibt ausschliesslich in den Unterordner TARGET_NAME der
// Freigabe. Wo die Freigabe eingebunden ist, nennt SHARE_DIR, am einfachsten in der Datei
// .env.local (nicht im Repository): SHARE_DIR=/mnt/freigabe
// Aufruf: npm run copy-to-share
import { cp, mkdir, readdir, rm, stat } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const TARGET_NAME = 'thunderbird-calendar-addin-dev'

export function shareTarget(shareDir: string | undefined): string {
  if (!shareDir) {
    throw new Error('SHARE_DIR fehlt. In .env.local eintragen, z. B. SHARE_DIR=/mnt/freigabe')
  }
  return join(shareDir, TARGET_NAME)
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path)
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw error
  }
}

export async function copyToShare(distDir: string, targetDir: string): Promise<void> {
  if (basename(targetDir) !== TARGET_NAME) {
    throw new Error(`Zielordner muss «${TARGET_NAME}» heissen, nicht «${targetDir}».`)
  }
  if (!(await exists(join(distDir, 'manifest.json')))) {
    throw new Error(`Kein Build in ${distDir} gefunden. Zuerst «npm run build» ausführen.`)
  }

  const share = dirname(targetDir)
  // CIFS mit «soft»-Mount: ein nicht erreichbarer Server liefert Fehler statt zu hängen
  const shareReachable = await exists(share).catch(() => false)
  if (!shareReachable) {
    throw new Error(`Freigabe nicht erreichbar: ${share}. Ist das Netzlaufwerk eingebunden?`)
  }

  try {
    await mkdir(targetDir, { recursive: true })
    for (const entry of await readdir(targetDir)) {
      await rm(join(targetDir, entry), { recursive: true, force: true })
    }
    await cp(distDir, targetDir, { recursive: true })
  } catch (error) {
    throw new Error(`Kopieren nach ${targetDir} fehlgeschlagen.`, { cause: error })
  }
}

const isCli =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isCli) {
  const distDir = fileURLToPath(new URL('../dist', import.meta.url))
  Promise.resolve()
    .then(async () => {
      const target = shareTarget(process.env.SHARE_DIR)
      await copyToShare(distDir, target)
      console.info(`Kopiert: ${distDir} → ${target}`)
    })
    .catch((error: unknown) => {
      console.error(error)
      process.exitCode = 1
    })
}
