import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { isAbsolute } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { FakeTelegram } from '../fake-telegram'

type AnyFunction = (this: unknown, ...args: unknown[]) => unknown

/** Every way in which the app changes files with promises. */
const CHANGES = ['mkdir', 'rename', 'rm', 'rmdir', 'unlink', 'utimes', 'writeFile'] as const
/** A stream writes the unpacked files with these. */
const STREAM = ['open', 'write'] as const
const REQUESTS = [
  'getChat',
  'listTopics',
  'getTopic',
  'createTopic',
  'upload',
  'send',
  'messagesAfter',
  'messagesById',
] as const

/**
 * Counts everything that leaves a trace outside the process: changes of files, writes to the
 * database, requests to Telegram. Kills the process with SIGKILL right before the given one, so
 * nothing in the app has a chance to clear up. `onStep` hears the name of every step before it.
 */
export function installKillSwitch(
  telegram: FakeTelegram,
  killAt: number,
  onStep: (name: string) => void,
): () => number {
  let count = 0
  const step = (name: string) => {
    count += 1
    onStep(name)
    if (count === killAt) process.kill(process.pid, 'SIGKILL')
  }
  const watch = (owner: object, method: string, name: string, isLookedAtAfter = false) => {
    const functions = owner as Record<string, AnyFunction>
    const original = functions[method]
    if (!original) throw new Error(`There is no ${name}`)
    functions[method] = function (...args) {
      step(describe(name, args))
      const result = original.apply(this, args)
      if (!isLookedAtAfter) return result
      return (result as Promise<unknown>).then((answer) => {
        // The server has done it, and the app does not know yet.
        step(`${name}, done`)
        return answer
      })
    }
  }

  for (const method of CHANGES) watch(fs.promises, method, method)
  for (const method of STREAM) watch(fs, method, `stream ${method}`)
  syncBuiltinESMExports()
  watch(DatabaseSync.prototype, 'exec', 'database')
  const db = new DatabaseSync(':memory:')
  watch(Object.getPrototypeOf(db.prepare('select 1')) as object, 'run', 'database run')
  db.close()
  for (const method of REQUESTS) watch(telegram, method, method, true)
  return () => count
}

/** Tells moving to `_done` from the work in `_temp`. */
function describe(name: string, args: unknown[]): string {
  const path = args.findLast((arg) => typeof arg === 'string' && isAbsolute(arg))
  const place = /[\\/](_done|_temp)([\\/]|$)/.exec(typeof path === 'string' ? path : '')?.[1]
  return place ? `${name} in ${place}` : name
}
