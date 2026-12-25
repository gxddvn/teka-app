import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { TelegramChat, TelegramTopic } from '../../core/telegram'
import type { OpenFolder, PlanResult, PlanSummary, TopicListResult } from '../../core/types'
import { texts } from '../../shared/texts'
import { PlanScreen } from './PlanScreen'
import { EMPTY_PLAN, FAMILY_CHAT, installFakeApi } from './testing/fake-api'

const FOLDER: OpenFolder = { path: '/Users/me/Архів', name: 'Архів' }

const PLAN: PlanSummary = {
  ...EMPTY_PLAN,
  topics: [
    {
      title: 'Відео',
      fileCount: 1,
      size: 5_000_000,
      folders: [{ path: [], fileCount: 1, size: 5_000_000 }],
    },
    {
      title: 'Фото',
      fileCount: 1234,
      size: 2_500_000_000,
      folders: [
        { path: [], fileCount: 1, size: 1000 },
        { path: ['2020', 'День народження'], fileCount: 1233, size: 2_499_999_000 },
      ],
    },
  ],
  fileCount: 1235,
  size: 2_505_000_000,
  messageCount: 2470,
}

const ok = (plan: PlanSummary): PlanResult => ({ ok: true, plan })
const plain = (element: HTMLElement | null) => element?.textContent.replace(/\s/g, ' ')

function setup(
  buildPlan: () => Promise<PlanResult | null>,
  chat: TelegramChat | null = null,
  listTopics?: () => Promise<TopicListResult>,
) {
  installFakeApi({ buildPlan, ...(listTopics ? { listTopics } : {}) })
  const onChooseAnother = vi.fn()
  const onStart = vi.fn()
  const view = render(
    <PlanScreen folder={FOLDER} chat={chat} onChooseAnother={onChooseAnother} onStart={onStart} />,
  )
  return { ...view, onChooseAnother, onStart }
}

/** A promise the test finishes by hand, to look at the screen in between. */
function deferred<T>() {
  let resolve: (value: T) => void = () => undefined
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

afterEach(cleanup)

test('shows topics with the number of files and size', async () => {
  setup(() => Promise.resolve(ok(PLAN)))
  const topics = within(await screen.findByRole('region', { name: texts.plan.listLabel }))
  expect(topics.getAllByRole('button').map(plain)).toEqual([
    'Відео1 файл5 МБ',
    'Фото1 234 файли2,5 ГБ',
  ])
  expect(plain(document.querySelector('.totals'))).toBe(
    '2 гілки1 235 файлів2,5 ГБ2 470 повідомлень',
  )
})

test('a topic opens down to its folders and closes again', async () => {
  setup(() => Promise.resolve(ok(PLAN)))
  const topic = await screen.findByRole('button', { name: /^Фото/ })
  expect(topic.getAttribute('aria-expanded')).toBe('false')
  await userEvent.click(topic)
  expect(topic.getAttribute('aria-expanded')).toBe('true')
  expect(plain(screen.getByText('2020 / День народження').closest('li'))).toBe(
    '2020 / День народження1 233 файли2,5 ГБ',
  )
  expect(screen.getByText(texts.plan.folderItself)).toBeTruthy()
  await userEvent.click(topic)
  expect(screen.queryByText('2020 / День народження')).toBeNull()
})

test('skipped files and warnings are listed apart, each with its reason', async () => {
  setup(() =>
    Promise.resolve(
      ok({
        ...PLAN,
        skipped: [
          { path: ['Відео', 'big.mov'], size: 3_000_000_000, reason: 'too-big' },
          { path: ['Фото', 'empty.jpg'], size: 0, reason: 'empty' },
        ],
        warnings: [{ path: ['старий.zip'], reason: 'zip-encrypted' }],
      }),
    ),
  )
  const skipped = (await screen.findByText(/Не підуть у Telegram: 2 файли/)).closest('details')
  expect(plain(skipped)).toContain(
    'Відео / big.mov · 3 ГБЗавеликий: Telegram приймає файли до 2,1 ГБ.',
  )
  expect(plain(skipped)).toContain('Фото / empty.jpgПорожній файл')
  const warnings = screen.getByText(/1 попередження/).closest('details')
  expect(plain(warnings)).toContain('старий.zipАрхів під паролем.')
})

test('a very long list is cut and says how much is left', async () => {
  const warnings = Array.from({ length: 250 }, (_, index) => ({
    path: [`${index}.zip`],
    reason: 'zip-damaged' as const,
  }))
  setup(() => Promise.resolve(ok({ ...PLAN, warnings })))
  expect(await screen.findByText(/^і ще 50 рядків$/)).toBeTruthy()
  expect(screen.queryByText('249.zip')).toBeNull()
})

test('scanning is visible until the plan is ready', async () => {
  const { promise, resolve } = deferred<PlanResult>()
  setup(() => promise)
  expect(screen.getByRole('status').textContent).toBe(texts.plan.scanning)
  resolve(ok(PLAN))
  await screen.findByRole('region', { name: texts.plan.listLabel })
  expect(screen.queryByRole('status')).toBeNull()
})

test('an empty folder says what to do', async () => {
  setup(() => Promise.resolve(ok(EMPTY_PLAN)))
  expect(await screen.findByRole('heading', { name: texts.plan.emptyTitle })).toBeTruthy()
  expect(screen.getByText(texts.plan.emptyHint)).toBeTruthy()
})

test('when every file is skipped, the screen points at the reasons', async () => {
  setup(() =>
    Promise.resolve(
      ok({ ...EMPTY_PLAN, skipped: [{ path: ['a', 'b.txt'], size: 0, reason: 'empty' }] }),
    ),
  )
  expect(await screen.findByText(texts.plan.emptyAllSkipped)).toBeTruthy()
})

test('refresh keeps the old plan on screen until the new one is ready', async () => {
  const next = deferred<PlanResult>()
  const buildPlan = vi
    .fn<() => Promise<PlanResult>>()
    .mockResolvedValueOnce(ok(PLAN))
    .mockReturnValueOnce(next.promise)
  setup(buildPlan)
  await userEvent.click(await screen.findByRole('button', { name: texts.plan.refresh }))
  expect(screen.getByRole('button', { name: /^Фото/ })).toBeTruthy()
  expect(
    screen.getByRole<HTMLButtonElement>('button', { name: texts.plan.refreshing }).disabled,
  ).toBe(true)
  next.resolve(ok(EMPTY_PLAN))
  await screen.findByRole('heading', { name: texts.plan.emptyTitle })
  expect(buildPlan).toHaveBeenCalledTimes(2)
})

test('a folder that disappeared is an error, and refresh still works', async () => {
  const buildPlan = vi
    .fn<() => Promise<PlanResult>>()
    .mockResolvedValueOnce({ ok: false, path: FOLDER.path, problem: 'missing' })
    .mockResolvedValueOnce(ok(PLAN))
  setup(buildPlan)
  expect((await screen.findByRole('alert')).textContent).toBe(texts.folder.problems.missing)
  await userEvent.click(screen.getByRole('button', { name: texts.plan.refresh }))
  await screen.findByRole('button', { name: /^Фото/ })
  expect(screen.queryByRole('alert')).toBeNull()
})

test('an unexpected failure is an error too', async () => {
  setup(() => Promise.reject(new Error('boom')))
  expect((await screen.findByRole('alert')).textContent).toBe(texts.unexpectedError)
})

test('a late answer for the previous folder is ignored', async () => {
  const first = deferred<PlanResult>()
  const buildPlan = vi
    .fn<() => Promise<PlanResult>>()
    .mockReturnValueOnce(first.promise)
    .mockResolvedValueOnce(ok(EMPTY_PLAN))
  const { rerender } = setup(buildPlan)
  rerender(
    <PlanScreen
      chat={null}
      folder={{ path: '/b', name: 'Б' }}
      onChooseAnother={vi.fn()}
      onStart={vi.fn()}
    />,
  )
  await screen.findByRole('heading', { name: texts.plan.emptyTitle })
  first.resolve(ok(PLAN))
  await first.promise
  expect(screen.queryByRole('button', { name: /^Фото/ })).toBeNull()
})

describe('the start', () => {
  const start = () => screen.findByRole<HTMLButtonElement>('button', { name: texts.upload.start })

  test('sends the shown plan to the chosen group', async () => {
    const { onStart } = setup(() => Promise.resolve(ok(PLAN)), FAMILY_CHAT)
    await screen.findByRole('region', { name: texts.plan.listLabel })
    await userEvent.click(await start())
    expect(onStart).toHaveBeenCalledExactlyOnceWith(FAMILY_CHAT.id)
  })

  test('is impossible without a group that fits', async () => {
    setup(() => Promise.resolve(ok(PLAN)), null)
    await screen.findByRole('region', { name: texts.plan.listLabel })
    expect((await start()).disabled).toBe(true)
  })

  test('is impossible while the folder is being scanned and when there is nothing to send', async () => {
    const scan = deferred<PlanResult>()
    setup(() => scan.promise, FAMILY_CHAT)
    expect((await start()).disabled).toBe(true)
    scan.resolve(ok(EMPTY_PLAN))
    await screen.findByRole('heading', { name: texts.plan.emptyTitle })
    expect((await start()).disabled).toBe(true)
  })
})

describe('topics that are already in the group', () => {
  const topic = (changes: Partial<TelegramTopic>): TelegramTopic => ({
    id: 5,
    title: 'Фото',
    isClosed: false,
    createdAt: 0,
    ...changes,
  })
  const inTelegram = (...topics: TelegramTopic[]) =>
    setup(
      () => Promise.resolve(ok(PLAN)),
      FAMILY_CHAT,
      () => Promise.resolve({ ok: true, topics }),
    )

  test('the plan shows what is new and what gets more files', async () => {
    inTelegram(topic({ title: 'Фото'.normalize('NFD') }))
    expect((await screen.findByText(texts.plan.targets.new)).parentElement?.textContent).toContain(
      'Відео',
    )
    expect(screen.getByText(texts.plan.targets.existing).parentElement?.textContent).toContain(
      'Фото',
    )
    expect(screen.queryByText(texts.plan.topicIssuesTitle(1))).toBeNull()
  })

  test('a closed one and twins are explained', async () => {
    inTelegram(
      topic({ title: 'Відео', isClosed: true }),
      topic({ id: 6 }),
      topic({ id: 7, createdAt: 9 }),
    )
    expect(await screen.findByText(texts.plan.topicIssuesTitle(2))).toBeTruthy()
    expect(screen.getByText(texts.plan.closedTopic)).toBeTruthy()
    expect(screen.getByText(texts.plan.twinTopics)).toBeTruthy()
  })

  test('without a chat nobody asks Telegram', async () => {
    const listTopics = vi.fn<() => Promise<TopicListResult>>()
    setup(() => Promise.resolve(ok(PLAN)), null, listTopics)
    await screen.findByRole('region', { name: texts.plan.listLabel })
    expect(listTopics).not.toHaveBeenCalled()
  })

  test('a failure is told, and a refresh asks again', async () => {
    const listTopics = vi
      .fn<() => Promise<TopicListResult>>()
      .mockResolvedValueOnce({ ok: false, problem: 'no-connection' })
      .mockResolvedValueOnce({ ok: true, topics: [] })
    setup(() => Promise.resolve(ok({ ...PLAN })), FAMILY_CHAT, listTopics)
    expect((await screen.findByRole('alert')).textContent).toBe(
      texts.plan.topicsFailed(texts.chat.problems['no-connection']),
    )
    await userEvent.click(screen.getByRole('button', { name: texts.plan.refresh }))
    expect(await screen.findAllByText(texts.plan.targets.new)).toHaveLength(2)
  })
})
