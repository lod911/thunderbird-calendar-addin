// Schreibt updates.json fort (Format für Thunderbird-Auto-Updates). Sie hängt mit der .xpi an
// jedem Release auf GitHub; fehlt die Datei des Vorgängers, beginnt die Liste neu.
// Aufruf: node scripts/update-manifest.ts <updates.json> <datei.xpi> <download-url> <erwartete-version>
// <download-url> ist https://github.com/<repo>/releases/download
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { basename, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { strFromU8, unzipSync } from 'fflate'

export interface XpiManifest {
  id: string
  version: string
  strictMinVersion: string | null
}

export interface UpdateEntry {
  version: string
  update_link: string
  update_hash: string
  applications?: { gecko: { strict_min_version: string } }
}

export interface UpdatesJson {
  addons: Record<string, { updates: UpdateEntry[] }>
}

export interface Release {
  manifest: XpiManifest
  updateLink: string
  /** SHA-256 der .xpi als Hex; Thunderbird prüft damit den Download */
  sha256: string
}

export function readXpiManifest(xpi: Uint8Array): XpiManifest {
  const entry = unzipSync(xpi, { filter: (file) => file.name === 'manifest.json' })['manifest.json']
  if (!entry) throw new Error('Die .xpi enthält keine manifest.json.')
  const manifest = JSON.parse(strFromU8(entry)) as {
    version: string
    browser_specific_settings?: { gecko?: { id?: string; strict_min_version?: string } }
  }
  const gecko = manifest.browser_specific_settings?.gecko
  if (!gecko?.id) throw new Error('manifest.json ohne browser_specific_settings.gecko.id.')
  return {
    id: gecko.id,
    version: manifest.version,
    strictMinVersion: gecko.strict_min_version ?? null,
  }
}

/** Adresse einer Datei am Release mit dem Tag `v<version>` */
export function releaseAssetUrl(downloadUrl: string, version: string, file: string): string {
  return `${downloadUrl.replace(/\/$/, '')}/v${version}/${file}`
}

export function addRelease(updates: UpdatesJson, release: Release): UpdatesJson {
  const { id, version, strictMinVersion } = release.manifest
  const entry: UpdateEntry = {
    version,
    update_link: release.updateLink,
    update_hash: `sha256:${release.sha256}`,
    ...(strictMinVersion
      ? { applications: { gecko: { strict_min_version: strictMinVersion } } }
      : {}),
  }
  const others = (updates.addons[id]?.updates ?? []).filter((u) => u.version !== version)
  return {
    ...updates,
    addons: { ...updates.addons, [id]: { updates: [...others, entry] } },
  }
}

/** Trägt die gepackte .xpi ein. Ihre Version muss die erwartete sein. */
export function addXpi(
  updates: UpdatesJson,
  xpi: { content: Uint8Array; fileName: string },
  downloadUrl: string,
  expectedVersion: string,
): UpdatesJson {
  const manifest = readXpiManifest(xpi.content)
  if (manifest.version !== expectedVersion) {
    throw new Error(
      `Version der .xpi (${manifest.version}) passt nicht zum Tag (${expectedVersion}). package.json und manifest.json anpassen.`,
    )
  }
  return addRelease(updates, {
    manifest,
    updateLink: releaseAssetUrl(downloadUrl, manifest.version, xpi.fileName),
    sha256: createHash('sha256').update(xpi.content).digest('hex'),
  })
}

async function main([updatesPath, xpiPath, downloadUrl, expectedVersion]: string[]): Promise<void> {
  if (!updatesPath || !xpiPath || !downloadUrl || !expectedVersion) {
    throw new Error(
      'Aufruf: update-manifest.ts <updates.json> <datei.xpi> <download-url> <version>',
    )
  }
  const updates: UpdatesJson = existsSync(updatesPath)
    ? JSON.parse(await readFile(updatesPath, 'utf8'))
    : { addons: {} }
  const xpi = { content: await readFile(xpiPath), fileName: basename(xpiPath) }
  const result = addXpi(updates, xpi, downloadUrl, expectedVersion)
  await writeFile(updatesPath, `${JSON.stringify(result, null, 2)}\n`)
  console.info(`updates.json: ${expectedVersion} eingetragen`)
}

const isCli =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isCli) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error)
    process.exitCode = 1
  })
}
