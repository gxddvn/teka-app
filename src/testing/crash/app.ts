import { appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { checkRootFolder } from '../../core/root-folder'
import { openStateDb } from '../../core/state-db'
import type { WorkState } from '../../core/types'
import { UploadJournal } from '../../core/upload-journal'
import { uploadRules } from '../../core/upload-rules'
import { UnpackRecordFile } from '../../main/unpack-record'
import { WorkService } from '../../main/work-service'
import { openTelegramOnDisk } from '../telegram-on-disk'
import { installKillSwitch } from './kill-switch'
import type { LaunchOptions } from './launch'

/**
 * One launch of the app without its window: does what the owner would do, until nothing is left
 * in the folder. A process of its own, because it is going to be killed.
 */
const options = JSON.parse(process.argv[2] ?? '') as LaunchOptions
const { world, chatId, killAt, lostAnswers, ...server } = options
const root = join(world, 'root')
const { telegram } = openTelegramOnDisk(join(world, 'telegram.json'), server)
for (let count = 0; count < lostAnswers; count += 1) telegram.loseNextAnswer('send')

const steps = join(world, 'steps.txt')
const countSteps = installKillSwitch(telegram, killAt, (name) => appendFileSync(steps, `${name}\n`))

const db = openStateDb(join(world, 'state.db'))
// Only a loss of power needs that, and here it would take most of the time.
db.exec('pragma synchronous = off')
const journal = new UploadJournal(db)

let onState: (state: WorkState) => void = () => undefined
const work = new WorkService({
  account: { use: (use) => use(telegram) },
  currentFolder: () => checkRootFolder(root),
  rules: () => uploadRules(),
  freeSpace: () => Promise.resolve(1e12),
  record: new UnpackRecordFile(join(world, 'unpacked.json')),
  journal: () => journal,
  makePreview: () => Promise.resolve(new Uint8Array([1, 2, 3])),
  makeThumbnail: () => Promise.resolve(null),
  pause: () => Promise.resolve(),
  onChange: (state) => onState(state),
  log: () => undefined,
})

/** The next state in which the app waits for the owner. */
const settled = () =>
  new Promise<WorkState>((resolve) => {
    onState = (state) => {
      // The state comes a moment before the work is over.
      if (state.step !== 'preparing' && state.step !== 'moving') setImmediate(resolve, state)
    }
  })

work.start()
const unfinished = await work.unfinished()
const folder = await checkRootFolder(root)
if (!folder.ok) throw new Error('The folder is gone')
const { archives, folders, files } = folder.contents
if (unfinished ?? archives + folders + files > 0) {
  let next = settled()
  if (unfinished) work.goOn()
  else work.prepare(chatId)
  let state = await next
  if (state.step === 'plan') {
    next = settled()
    work.begin(chatId)
    state = await next
  }
  if (state.step !== 'finished' || state.report?.stoppedBy !== null || state.report.failed.length) {
    throw new Error(`It did not finish: ${JSON.stringify(state)}`)
  }
}
await work.stop()
if (await work.unfinished()) throw new Error('Something is still unfinished')
console.log(countSteps())
