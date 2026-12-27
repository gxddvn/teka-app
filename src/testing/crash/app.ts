import { appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { checkRootFolder } from '../../core/root-folder'
import { openStateDb } from '../../core/state-db'
import type { WorkState } from '../../core/types'
import { UploadJournal } from '../../core/upload-journal'
import { uploadRules } from '../../core/upload-rules'
import { UnpackRecordFile } from '../../main/unpack-record'
import { WorkService } from '../../main/work-service'
import { LANGUAGES } from '../../shared/language'
import { TEXTS } from '../../shared/texts'
import { openTelegramOnDisk } from '../telegram-on-disk'
import { installKillSwitch } from './kill-switch'
import { skipFlushing } from './skip-flushing'
import type { LaunchOptions } from './launch'

/**
 * One launch of the app without its window: does what the owner would do, until nothing is left
 * in the folder. A process of its own, because it is going to be killed.
 */
const options = JSON.parse(process.argv[2] ?? '') as LaunchOptions
const { world, chatId, killAt, cancelAt, lostAnswers, language, ...server } = options
const root = join(world, 'root')
const { telegram } = openTelegramOnDisk(join(world, 'telegram.json'), server)
for (let count = 0; count < lostAnswers; count += 1) telegram.loseNextAnswer('send')

await skipFlushing(world)
const steps = join(world, 'steps.txt')
let step = 0
let cancel = () => undefined
const countSteps = installKillSwitch(telegram, killAt, (name) => {
  appendFileSync(steps, `${name}\n`)
  step += 1
  if (step === cancelAt) cancel()
})

const journal = new UploadJournal(openStateDb(join(world, 'state.db')))

let onState: (state: WorkState) => void = () => undefined
const work = new WorkService({
  account: { use: (use) => use(telegram) },
  currentFolder: () => checkRootFolder(root),
  rules: () => ({ ...uploadRules(), maxFileSize: 100, partSize: 40 }),
  freeSpace: () => Promise.resolve(1e12),
  record: new UnpackRecordFile(join(world, 'unpacked.json')),
  journal: () => journal,
  makePreview: () => Promise.resolve(new Uint8Array([1, 2, 3])),
  makeThumbnail: () => Promise.resolve(null),
  describeParts: (file) => ({
    text: TEXTS[language].inTopic.parts(file),
    variants: LANGUAGES.map((name) => TEXTS[name].inTopic.parts(file)),
  }),
  pause: () => Promise.resolve(),
  onChange: (state) => onState(state),
  log: { note: () => undefined, problem: () => undefined },
})

/** The next state in which the app waits for the owner. */
const settled = () =>
  new Promise<WorkState>((resolve) => {
    onState = (state) => {
      // The state comes a moment before the work is over.
      if (state.step !== 'preparing' && state.step !== 'moving') setImmediate(resolve, state)
    }
  })

let isCancelled = false
cancel = () => {
  isCancelled = true
  void work.stop()
}

/** From the first screen to the report, or back to the first screen when it was cancelled. */
async function goThrough(): Promise<WorkState | null> {
  const unfinished = await work.unfinished()
  const folder = await checkRootFolder(root)
  if (!folder.ok) throw new Error('The folder is gone')
  const { archives, folders, files } = folder.contents
  if (!unfinished && archives + folders + files === 0) return null
  const next = settled()
  if (unfinished) work.goOn()
  else work.prepare(chatId)
  const state = await next
  if (state.step !== 'plan') return state
  const end = settled()
  work.begin(chatId)
  return end
}

work.start()
let state = await goThrough()
if (isCancelled && state?.step === 'idle') state = await goThrough()
if (
  state &&
  (state.step !== 'finished' || state.report.stoppedBy !== null || state.report.failed.length)
) {
  throw new Error(`It did not finish: ${JSON.stringify(state)}`)
}
await work.stop()
if (await work.unfinished()) throw new Error('Something is still unfinished')
// Nothing is left to do, and a timer of the app would only hold the process for a while.
process.stdout.write(String(countSteps()), () => process.exit())
