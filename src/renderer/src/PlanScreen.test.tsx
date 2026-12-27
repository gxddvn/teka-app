import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { TelegramChat, TelegramTopic } from '../../core/telegram'
import type { PlanSummary, TopicListResult } from '../../core/types'
import type { TekaApi } from '../../shared/ipc'
import { uk as texts } from '../../shared/texts/uk'
import { PlanScreen } from './PlanScreen'
import { EMPTY_PLAN, FAMILY_CHAT, installFakeApi } from './testing/fake-api'

const PLAN: PlanSummary = {
  ...EMPTY_PLAN,
  sources: [
    {
      kind: 'archive',
      name: 'Сімʼя_2024.zip',
      hasGaps: true,
      topics: [
        { id: 0, title: 'Сімʼя_2024', fileCount: 1, size: 5_000_000, sentFiles: 0 },
        { id: 1, title: 'Фото', fileCount: 1234, size: 2_500_000_000, sentFiles: 0 },
      ],
    },
    {
      kind: 'folder',
      name: 'Відео',
      hasGaps: false,
      topics: [{ id: 2, title: 'Відео', fileCount: 2, size: 1000, sentFiles: 0 }],
    },
  ],
  fileCount: 1237,
  size: 2_505_001_000,
}

interface Options {
  plan?: PlanSummary
  chat?: TelegramChat | null
  api?: Partial<TekaApi<File>>
}

function setup({ plan = PLAN, chat = FAMILY_CHAT, api = {} }: Options = {}) {
  installFakeApi(api)
  const onStart = vi.fn()
  const onBack = vi.fn()
  render(<PlanScreen plan={plan} chat={chat} error={null} onStart={onStart} onBack={onBack} />)
  return { onStart, onBack }
}

const plain = (element: Element | null) => element?.textContent.replace(/\s/g, ' ')
const topicRow = (title: string) => screen.findByRole('button', { name: new RegExp(`^${title}`) })
const button = (name: string) => screen.findByRole<HTMLButtonElement>('button', { name })

afterEach(cleanup)

test('shows the topics under the archive or folder they come from', async () => {
  setup({ api: { listTopics: () => new Promise(() => undefined) } })
  await screen.findByRole('heading', { name: texts.plan.title })
  const panes = [...document.querySelectorAll('.pane')]
  expect(panes.map((pane) => plain(pane.querySelector('h2')))).toEqual([
    'Сімʼя_2024.zip архів',
    'Відео папка',
  ])
  expect(panes.map((pane) => [...pane.querySelectorAll('button')].map(plain))).toEqual([
    ['Сімʼя_20241 файл, 5 МБ', 'Фото1 234 файли, 2,5 ГБ'],
    ['Відео2 файли, 1 КБ'],
  ])
  expect(plain(document.querySelector('.inside'))).toBe('1 237файлів у 3 гілках, 2,5 ГБ')
  // Only this one holds something that cannot be sent.
  expect(panes.map((pane) => plain(pane)?.includes(texts.plan.staysHere))).toEqual([true, false])
})

test('says how much of the plan is in Telegram already', async () => {
  const topics = [{ id: 0, title: 'Фото', fileCount: 1237, size: 9, sentFiles: 1200 }]
  const sources = [{ kind: 'folder' as const, name: 'Фото', hasGaps: false, topics }]
  const plan = { ...PLAN, sources, sentFiles: 1200, sentSize: 2_500_000_000 }
  const { onStart } = setup({ plan })
  await screen.findByRole('heading', { name: texts.plan.title })
  const inside = () => plain(document.querySelector('.inside'))
  expect(inside()).toBe('37файлів піде, 5 МБ1 200 уже в Telegram, удруге не підуть')
  expect(plain(await topicRow('Фото'))).toContain('1 200 уже в Telegram')
  expect(screen.queryByText(texts.plan.nothingNew)).toBeNull()

  await userEvent.click(screen.getByRole('checkbox', { name: texts.plan.sendAgain }))
  expect(inside()).toBe('1 237файлів у 1 гілці, 2,5 ГБ')
  await userEvent.click(await button(texts.plan.start))
  expect(onStart).toHaveBeenCalledExactlyOnceWith(FAMILY_CHAT.id, true)
})

test('a folder that is in Telegram as a whole only has to be moved', async () => {
  const topics = [{ id: 0, title: 'Фото', fileCount: 3, size: 9, sentFiles: 3 }]
  const sources = [{ kind: 'folder' as const, name: 'Фото', hasGaps: false, topics }]
  const files = [{ folder: [], name: 'а.jpg', size: 1000, isSent: true }]
  setup({
    plan: { ...EMPTY_PLAN, sources, fileCount: 3, size: 9, sentFiles: 3, sentSize: 9 },
    api: { topicFiles: () => Promise.resolve({ files, total: 1 }) },
  })
  await screen.findByText(texts.plan.nothingNew)
  expect(plain(document.querySelector('.inside'))).toContain('0нових файлів')
  const topic = await topicRow('Фото')
  expect(plain(topic)).toContain('усе вже в Telegram')
  await userEvent.click(topic)
  expect(plain(await screen.findByRole('listitem'))).toBe('а.jpg1 КБ, уже в Telegram')
})

test('says what is not as it was the last time', async () => {
  const plan = {
    ...PLAN,
    changed: [['Відео', 'а.mov']],
    missing: [['Дача.zip'], ['Відео', 'б.mov']],
  }
  setup({ plan })
  const missing = (await screen.findByText('Зникло з папки: 2')).closest('details')
  expect(missing?.open).toBe(true)
  expect(plain(missing)).toContain('Відео / б.mov')
  expect(plain(missing)).toContain(texts.plan.missing)
  const changed = screen.getByText('Змінилося після відправки: 1 файл').closest('details')
  expect(plain(changed)).toContain('Відео / а.mov')
})

test('a topic opens down to its files and closes again', async () => {
  const topicFiles = vi.fn(() =>
    Promise.resolve({
      files: [
        { folder: [], name: 'а.jpg', size: 1000, isSent: false },
        { folder: ['2020', 'Літо'], name: 'б.jpg', size: 2000, isSent: false },
        { folder: ['2020', 'Літо'], name: 'в.jpg', size: 3000, isSent: false },
      ],
      total: 1234,
    }),
  )
  setup({ api: { topicFiles } })
  const topic = await topicRow('Фото')
  expect(topic.getAttribute('aria-expanded')).toBe('false')
  await userEvent.click(topic)
  expect(topic.getAttribute('aria-expanded')).toBe('true')
  expect(topicFiles).toHaveBeenCalledExactlyOnceWith(1)
  expect((await screen.findAllByRole('listitem')).map(plain)).toEqual([
    'а.jpg1 КБ',
    '2020 / Літоб.jpg2 КБ',
    'в.jpg3 КБ',
    'і ще 1 231 файл',
  ])
  await userEvent.click(topic)
  expect(screen.queryByText('а.jpg')).toBeNull()
})

test('big and skipped files and warnings are listed apart, each with its reason', async () => {
  setup({
    plan: {
      ...PLAN,
      split: [{ path: ['Відео', 'big.mov'], size: 3_000_000_000, parts: 2 }],
      skipped: [{ path: ['Фото', 'empty.jpg'], size: 0, reason: 'empty' }],
      warnings: [{ path: ['старий.zip'], reason: 'zip-encrypted' }],
    },
  })
  const split = (await screen.findByText(/Підуть частинами: 1 файл/)).closest('details')
  expect(plain(split)).toContain(
    'Відео / big.mov · 3 ГБ2 частини, бо Telegram приймає файли до 2,1 ГБ.',
  )
  const skipped = screen.getByText(/Не підуть у Telegram: 1 файл/).closest('details')
  expect(plain(skipped)).toContain('Фото / empty.jpgПорожній файл')
  const warnings = screen.getByText(/1 попередження/).closest('details')
  expect(plain(warnings)).toContain('старий.zipАрхів під паролем.')
})

test('files that are only in iCloud are counted, so a long wait is no surprise', async () => {
  setup({ plan: { ...PLAN, inCloud: { files: 2, bytes: 3_000_000_000 } } })
  const note = await screen.findByText(/лише в iCloud/)
  expect(plain(note)).toContain('2 файли (3 ГБ) лежать лише в iCloud. Teka завантажить їх')
})

test('a very long list is cut and says how much is left', async () => {
  const warnings = Array.from({ length: 250 }, (_, index) => ({
    path: [`${index}.zip`],
    reason: 'zip-damaged' as const,
  }))
  setup({ plan: { ...PLAN, warnings } })
  expect(await screen.findByText(/^і ще 50 рядків$/)).toBeTruthy()
  expect(screen.queryByText('249.zip')).toBeNull()
})

test('an empty plan says what to do, or points at the reasons', async () => {
  const { onBack } = setup({ plan: EMPTY_PLAN })
  expect(await screen.findByRole('heading', { name: texts.plan.emptyTitle })).toBeTruthy()
  expect(screen.getByText(texts.plan.emptyHint)).toBeTruthy()
  await userEvent.click(await button(texts.plan.back))
  expect(onBack).toHaveBeenCalledOnce()
  cleanup()

  setup({
    plan: { ...EMPTY_PLAN, skipped: [{ path: ['a', 'b.txt'], size: 0, reason: 'empty' }] },
  })
  expect(await screen.findByText(texts.plan.emptyWithReasons)).toBeTruthy()
})

test('the plan goes to the chosen group, or back', async () => {
  const { onStart, onBack } = setup()
  await userEvent.click(await button(texts.plan.start))
  expect(onStart).toHaveBeenCalledExactlyOnceWith(FAMILY_CHAT.id, false)
  await userEvent.click(await button(texts.plan.back))
  expect(onBack).toHaveBeenCalledOnce()
})

test('without a group that fits nothing can be sent, and nobody asks Telegram', async () => {
  const listTopics = vi.fn<() => Promise<TopicListResult>>()
  setup({ chat: null, api: { listTopics } })
  expect((await button(texts.plan.start)).disabled).toBe(true)
  expect(listTopics).not.toHaveBeenCalled()
})

describe('topics that are already in the group', () => {
  const topic = (changes: Partial<TelegramTopic>): TelegramTopic => ({
    id: 5,
    title: 'Фото',
    isClosed: false,
    createdAt: 0,
    lastMessageId: 5,
    ...changes,
  })
  const inTelegram = (...topics: TelegramTopic[]) =>
    setup({ api: { listTopics: () => Promise.resolve({ ok: true, topics }) } })

  test('the plan shows what is new and what is there', async () => {
    inTelegram(topic({ title: 'Фото'.normalize('NFD') }))
    await waitFor(async () =>
      expect(plain(await topicRow('Фото'))).toContain(texts.plan.targets.existing),
    )
    expect(plain(await topicRow('Відео'))).toContain(texts.plan.targets.new)
    expect(screen.queryByText(texts.plan.topicIssuesTitle(1))).toBeNull()
    expect(screen.queryByRole('button', { name: texts.plan.checkAgain })).toBeNull()
  })

  test('a closed one and twins are explained and can be checked again', async () => {
    const listTopics = vi
      .fn<() => Promise<TopicListResult>>()
      .mockResolvedValueOnce({
        ok: true,
        topics: [
          topic({ title: 'Відео', isClosed: true }),
          topic({ id: 6 }),
          topic({ id: 7, createdAt: 9 }),
        ],
      })
      .mockResolvedValue({ ok: true, topics: [] })
    setup({ api: { listTopics } })
    expect(await screen.findByText(texts.plan.topicIssuesTitle(2))).toBeTruthy()
    expect(screen.getByText(texts.plan.closedTopic)).toBeTruthy()
    expect(screen.getByText(texts.plan.twinTopics)).toBeTruthy()
    await userEvent.click(await button(texts.plan.checkAgain))
    await waitFor(() => expect(screen.queryByText(texts.plan.topicIssuesTitle(2))).toBeNull())
  })

  test('a failure is told, and Telegram can be asked again', async () => {
    const listTopics = vi
      .fn<() => Promise<TopicListResult>>()
      .mockResolvedValueOnce({ ok: false, problem: 'no-connection' })
      .mockResolvedValueOnce({ ok: true, topics: [] })
    setup({ api: { listTopics } })
    expect((await screen.findByRole('alert')).textContent).toBe(
      texts.plan.topicsFailed(texts.chat.problems['no-connection']),
    )
    await userEvent.click(await button(texts.plan.checkAgain))
    expect(await screen.findAllByText(texts.plan.targets.new)).toHaveLength(3)
  })
})
