// Setzt die Version in package.json, package-lock.json und im Add-in-Manifest.
// Aufruf: npm run set-version -- 0.1.0   (danach committen und Tag v0.1.0 setzen)
import { readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Ersetzt die ersten `count` Versionsangaben im Text; Formatierung der Datei bleibt erhalten. */
async function replaceVersion(path: string, version: string, count: number): Promise<void> {
  let text = await readFile(path, 'utf8')
  let start = 0
  for (let i = 0; i < count; i++) {
    const match = /"version"(\s*):(\s*)"[^"]*"/.exec(text.slice(start))
    if (!match) throw new Error(`Keine Versionsangabe in ${path} gefunden`)
    const at = start + match.index
    const replacement = `"version"${match[1]}:${match[2]}"${version}"`
    text = text.slice(0, at) + replacement + text.slice(at + match[0].length)
    start = at + replacement.length
  }
  await writeFile(path, text)
}

export async function setVersion(
  version: string,
  root: string,
  manifestPath = 'src/manifest.json',
): Promise<void> {
  // Thunderbird erlaubt nur Zahlen mit Punkten (keine Vorab-Kennungen wie -beta)
  if (!/^\d+\.\d+\.\d+$/.test(version)) {
    throw new Error(`Ungültige Version «${version}», erwartet z. B. 0.1.0`)
  }
  await replaceVersion(join(root, 'package.json'), version, 1)
  // npm-Reihenfolge: zuerst die Wurzel, dann packages[""] (das Projekt selbst)
  await replaceVersion(join(root, 'package-lock.json'), version, 2)
  await replaceVersion(join(root, manifestPath), version, 1)
}

const isCli =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isCli) {
  const version = process.argv[2] ?? ''
  setVersion(version, fileURLToPath(new URL('..', import.meta.url)))
    .then(() =>
      console.info(`Version ${version} gesetzt. Jetzt committen und Tag v${version} setzen.`),
    )
    .catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : error)
      process.exitCode = 1
    })
}
