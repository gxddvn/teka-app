import { createHash } from 'node:crypto'
import { appendFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { FakeTelegram } from '../testing/fake-telegram'
import { memoryJournal } from '../testing/state'
import { makeTempDir, writeTree } from '../testing/temp-dir'
import { buildPlan, filesOf } from './plan'
import { recallSent, type RecallDeps } from './recall'
import { scanFolder } from './scan'
import { buildSources } from './sources'
import type { DeliveredFile } from './upload-journal'
import { uploadRules } from './upload-rules'

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')

/** A folder with one file, and a journal that remembers whatever the test wants. */
async function setup(text = 'привіт') {
  const path = await makeTempDir()
  await writeTree(path, { 'Лист/a.txt': text })
  const { files } = await scanFolder(path)
  const root = { path, name: 'Корінь' }
  const { sources } = buildPlan(buildSources({ root, files, archives: [] }), uploadRules())
  const [file] = sources.flatMap(({ topics }) => topics.flatMap(filesOf))
  if (!file) throw new Error('No file')

  const telegram = new FakeTelegram()
  const chat = telegram.addChat()
  const topic = telegram.addTopic(chat.id, { title: 'Лист' })
  const send = async (size: number, topicId = topic.id) => {
    const uploaded = { name: 'a.txt', size, handle: '' }
    const content = { kind: 'document' as const, file: uploaded }
    const randomId = BigInt(telegram.calls.length + 1)
    const { messageId } = await telegram.send({ chatId: chat.id, topicId, randomId, content })
    return messageId
  }
  const progress: [number, number][] = []
  const recall = (
    delivered: DeliveredFile[],
    deps: Partial<RecallDeps> = {},
    signal?: AbortSignal,
  ) =>
    recallSent(
      chat.id,
      sources,
      memoryJournal().load(path, chat.id),
      {
        withTelegram: (work) => work(telegram),
        journal: { findDelivered: () => delivered },
        onProgress: (size, bytes) => progress.push([size, bytes]),
        pause: () => Promise.resolve(),
        ...deps,
      },
      signal ?? new AbortController().signal,
    )
  return { path, file, telegram, chat, topic, send, recall, progress }
}

test('nobody is asked when nothing is remembered', async () => {
  const { recall, telegram } = await setup()
  await expect(recall([])).resolves.toEqual({ recalled: new Map(), lost: new Set() })
  expect(telegram.calls).toEqual([])
})

test('the same bytes in the same topic are known, whichever copy has brought them', async () => {
  const { recall, topic, send, file, progress } = await setup()
  const part = async (text: string) => ({
    size: file.size,
    sha256: sha256(text),
    messageId: await send(file.size),
  })
  const other = { chatTopicId: topic.id, parts: [await part('бувай!')] }
  const same = { chatTopicId: topic.id, parts: [await part('привіт')] }
  const { recalled } = await recall([other, same])
  expect([...recalled]).toEqual([[file, same]])
  expect(progress.at(-1)).toEqual([12, 12])
})

describe('a file goes once more when', () => {
  test.each<[string, (world: Awaited<ReturnType<typeof setup>>) => Promise<DeliveredFile>]>([
    [
      'the message is in another topic',
      async ({ telegram, chat, send, file }) => {
        const { id } = telegram.addTopic(chat.id, { title: 'Інша' })
        const messageId = await send(file.size, id)
        return {
          chatTopicId: id,
          parts: [{ size: file.size, sha256: sha256('привіт'), messageId }],
        }
      },
    ],
    [
      'the message holds something else now',
      async ({ topic, send, file }) => {
        const messageId = await send(file.size + 1)
        const parts = [{ size: file.size, sha256: sha256('привіт'), messageId }]
        return { chatTopicId: topic.id, parts }
      },
    ],
    [
      'somebody else has sent the message',
      ({ telegram, chat, topic, file }) => {
        const { size } = file
        telegram.addForeignMessage(chat.id, topic.id, { kind: 'document', name: 'a.txt', size })
        const messageId = telegram.messagesIn(chat.id, 'Лист')[0]?.id ?? 0
        const parts = [{ size, sha256: sha256('привіт'), messageId }]
        return Promise.resolve({ chatTopicId: topic.id, parts })
      },
    ],
    [
      'it has changed since the folder was looked through',
      async ({ path, topic, send, file }) => {
        const messageId = await send(file.size)
        await appendFile(join(path, 'Лист/a.txt'), '!')
        const parts = [{ size: file.size, sha256: sha256('привіт'), messageId }]
        return { chatTopicId: topic.id, parts }
      },
    ],
    [
      'the remembered pieces do not make the whole file',
      async ({ topic, send }) => {
        const parts = [{ size: 4, sha256: sha256('пр'), messageId: await send(4) }]
        return { chatTopicId: topic.id, parts }
      },
    ],
  ])('%s', async (_when, remember) => {
    const world = await setup()
    const { recalled } = await world.recall([await remember(world)])
    expect(recalled.size).toBe(0)
  })
})

test('reading of files ends at once when it is cancelled', async () => {
  const { recall, topic, send, file } = await setup('x'.repeat(3 * 1024 * 1024))
  const controller = new AbortController()
  const parts = [{ size: file.size, sha256: '', messageId: await send(file.size) }]
  const seen: number[] = []
  const onProgress = (_size: number, bytes: number) => {
    seen.push(bytes)
    controller.abort()
  }
  const work = recall([{ chatTopicId: topic.id, parts }], { onProgress }, controller.signal)
  await expect(work).rejects.toThrow('aborted')
  expect(seen).toEqual([1024 * 1024])
})
