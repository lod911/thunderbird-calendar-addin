// Packt dist/ als .xpi (ZIP mit manifest.json an der Wurzel). Lokal und in der CI identisch.
// Aufruf: npm run pack-xpi  →  artifacts/<name>-<version>.xpi
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { type Zippable, zipSync } from 'fflate'

export function xpiFileName(name: string, version: string): string {
  return `${name}-${version}.xpi`
}

export async function packXpi(distDir: string, xpiPath: string): Promise<void> {
  const manifestPresent = await stat(join(distDir, 'manifest.json')).then(
    () => true,
    () => false,
  )
  if (!manifestPresent) {
    throw new Error(`Kein Build in ${distDir} gefunden. Zuerst «npm run build» ausführen.`)
  }

  const entries = await readdir(distDir, { withFileTypes: true, recursive: true })
  const files: Zippable = {}
  for (const entry of entries) {
    if (!entry.isFile() || entry.name.startsWith('.')) continue
    // Source Maps enthalten den Quellcode des privaten Repos; .xpi sind öffentlich
    if (entry.name.endsWith('.map')) continue
    const path = join(entry.parentPath, entry.name)
    const content = entry.name.endsWith('.js')
      ? new TextEncoder().encode(
          (await readFile(path, 'utf8')).replace(/\n\/\/# sourceMappingURL=\S+\s*$/, ''),
        )
      : await readFile(path)
    // ZIP verlangt «/» als Trennzeichen, auch wenn unter Windows gepackt wird
    files[relative(distDir, path).split(sep).join('/')] = content
  }

  await mkdir(dirname(xpiPath), { recursive: true })
  await writeFile(xpiPath, zipSync(files, { level: 9 }))
}

const isCli =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isCli) {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')) as {
    name: string
    version: string
  }
  const xpiPath = join(root, 'artifacts', xpiFileName(pkg.name, pkg.version))
  try {
    await packXpi(join(root, 'dist'), xpiPath)
    console.info(`Gepackt: ${xpiPath}`)
  } catch (error) {
    console.error(error)
    process.exitCode = 1
  }
}
