import { execFile, type ExecFileException } from 'node:child_process'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { build } from 'vite'
import type { Language } from '../../shared/language'
import { isWindows } from '../windows'
import type { FakeOptions } from '../fake-telegram'

export interface LaunchOptions extends Pick<FakeOptions, 'forgetsNumbers' | 'hidesHistory'> {
  /** The folder with everything that outlives the app. */
  world: string
  chatId: number
  /** The step before which the app is killed; 0 lets it live. */
  killAt: number
  /** The step at which the owner cancels the work, to go on with it at once; 0 for never. */
  cancelAt: number
  /** So many answers to messages never arrive. */
  lostAnswers: number
  /** Every launch may have its own: the owner has changed it in between. */
  language: Language
}

/** Here Node finds the packages of the project. Its own for every run, as two may go at once. */
const OUT = join(
  import.meta.dirname,
  `../../../node_modules/.cache/teka-crash/${String(process.pid)}`,
)

export async function buildApp(): Promise<void> {
  await build({
    configFile: false,
    logLevel: 'error',
    build: {
      ssr: join(import.meta.dirname, 'app.ts'),
      outDir: OUT,
      emptyOutDir: true,
      rollupOptions: { output: { entryFileNames: 'app.mjs' } },
    },
  })
}

export function removeApp(): Promise<void> {
  return rm(OUT, { recursive: true, force: true })
}

/** How many steps the app has made; null when it was killed, as it should be. */
export async function launch(options: LaunchOptions): Promise<number | null> {
  return new Promise((resolve, reject) => {
    const args = ['--no-warnings', join(OUT, 'app.mjs'), JSON.stringify(options)]
    execFile(process.execPath, args, { timeout: 30_000 }, (error, stdout, stderr) => {
      if (!error) resolve(Number(stdout))
      else if (isKilled(error) && options.killAt > 0 && !stderr) resolve(null)
      else reject(new Error(`The app has failed: ${stderr || error.message}`))
    })
  })
}

/** Windows has no signals: who is killed there only ends with 1, and without a single word. */
function isKilled({ signal, code, killed }: ExecFileException): boolean {
  return isWindows ? code === 1 && !killed : signal === 'SIGKILL'
}
