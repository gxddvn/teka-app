import { chmod, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, relative, sep } from 'node:path'
import { onTestFinished } from 'vitest'

/** A fresh folder that is removed after the test. Tests never touch any other place. */
export async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'teka-test-'))
  onTestFinished(async () => {
    await unlock(dir)
    await rm(dir, { recursive: true, force: true })
  })
  return dir
}

/** Creates files from a map of relative path → content; a path that ends with `/` is an empty folder. */
export async function writeTree(
  root: string,
  tree: Record<string, string | Uint8Array>,
): Promise<void> {
  for (const [path, content] of Object.entries(tree)) {
    const target = join(root, path)
    if (path.endsWith('/')) {
      await mkdir(target, { recursive: true })
    } else {
      await mkdir(dirname(target), { recursive: true })
      await writeFile(target, content)
    }
  }
}

/** The path inside the folder, with `/` on every system. */
export function pathIn(root: string, path: string): string {
  return relative(root, path).split(sep).join('/')
}

/** Paths of all files under the folder, sorted, with `/` on every system. */
export async function listTree(root: string): Promise<string[]> {
  const entries = await readdir(root, { withFileTypes: true, recursive: true })
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => pathIn(root, join(entry.parentPath, entry.name)).normalize('NFC'))
    .sort()
}

async function unlock(dir: string): Promise<void> {
  await chmod(dir, 0o700).catch(() => undefined)
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
  for (const entry of entries) if (entry.isDirectory()) await unlock(join(dir, entry.name))
}
