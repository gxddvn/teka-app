import { expect, test } from 'vitest'
import type { UploadProgress } from '../core/types'
import { UploadPace } from './upload-pace'

const PROGRESS: UploadProgress = {
  fileCount: 3,
  size: 60,
  done: { files: 2, bytes: 40 },
  topics: [{ files: 2, bytes: 40 }],
  sources: [null],
  current: { topicId: 0, folder: ['Море'], name: 'таємниця.jpg' },
  wait: null,
  pace: null,
}

test('writes every wait once and the total, without any names', () => {
  const lines: string[] = []
  let time = 1000
  const pace = new UploadPace(
    (line) => lines.push(line),
    () => time,
  )
  pace.countMessage()
  pace.countMessage()
  time += 5000
  const wait = { reason: 'flood' as const, until: time + 30_000 }
  pace.note({ ...PROGRESS, wait })
  pace.note({ ...PROGRESS, wait })
  pace.note(PROGRESS)
  time += 30_000
  pace.countPhase('upload', 2600)
  pace.countPhase('upload', 1000)
  pace.countPhase('gap', 900)
  pace.finish(PROGRESS, {
    sentFiles: 2,
    recalledFiles: 0,
    failed: [],
    waiting: [],
    changed: [],
    withoutPreview: [],
    withoutCaption: [],
    stoppedBy: null,
  })
  expect(lines).toEqual([
    'Upload: flood wait of 30 s after 5 s, 2 messages, 2 files, 40 bytes',
    'Upload: finished, sent 2 files, 35 s, 2 messages, 2 files, 40 bytes',
    'Upload: time went to preview 0 s, upload 4 s, gap 1 s, send 0 s',
  ])
})
