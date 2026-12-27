import { open } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'

/**
 * Leaves what is written in the cache of the system. A killed process loses nothing that way: only
 * a loss of power needs the disk itself, and here it would take most of the time.
 */
export async function skipFlushing(folder: string): Promise<void> {
  const handle = await open(folder)
  const files = Object.getPrototypeOf(handle) as { sync: () => Promise<void> }
  files.sync = () => Promise.resolve()
  await handle.close()

  const databases = DatabaseSync.prototype
  const exec = Reflect.get(databases, 'exec')
  databases.exec = function (sql) {
    exec.call(this, sql.replace('synchronous = full', 'synchronous = off'))
  }
}
