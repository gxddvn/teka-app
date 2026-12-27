import { act, cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type {
  PlanSummary,
  SourceOutcome,
  UploadProgress,
  UploadReport,
  UploadStop,
  WorkState,
} from '../../core/types'
import type { TekaApi } from '../../shared/ipc'
import { uk as texts } from '../../shared/texts/uk'
import { App } from './App'
import { EMPTY_PLAN, installFakeApi, PHOTOS, SIGNED_IN } from './testing/fake-api'

const PLAN: PlanSummary = {
  ...EMPTY_PLAN,
  sources: [
    {
      kind: 'archive',
      name: 'Сімʼя.zip',
      hasGaps: false,
      topics: [
        { id: 0, title: 'Сімʼя', fileCount: 40, size: 1_000_000_000, sentFiles: 0 },
        { id: 1, title: 'Подорожі', fileCount: 200, size: 3_000_000_000, sentFiles: 0 },
      ],
    },
    {
      kind: 'folder',
      name: 'Дача',
      hasGaps: false,
      topics: [{ id: 2, title: 'Дача', fileCount: 100, size: 1_000_000_000, sentFiles: 0 }],
    },
  ],
  fileCount: 340,
  size: 5_000_000_000,
}

const PROGRESS: UploadProgress = {
  fileCount: 340,
  size: 5_000_000_000,
  done: { files: 112, bytes: 1_200_000_000 },
  topics: [
    { files: 0, bytes: 0 },
    { files: 12, bytes: 200_000_000 },
    { files: 100, bytes: 1_000_000_000 },
  ],
  sources: [null, { moved: true }],
  current: { topicId: 1, folder: ['Львів', 'Ніч'], name: 'їжак.jpg' },
  wait: null,
  pace: null,
}

const REPORT: UploadReport = {
  sentFiles: 340,
  recalledFiles: 0,
  failed: [],
  waiting: [],
  changed: [],
  withoutPreview: [],
  withoutCaption: [],
  stoppedBy: null,
}

const moving = (
  progress: Partial<UploadProgress> = {},
  isPaused = false,
): Extract<WorkState, { step: 'moving' }> => ({
  step: 'moving',
  sources: PLAN.sources,
  progress: { ...PROGRESS, ...progress },
  isPaused,
})

const finished = (report: Partial<UploadReport>, sources: (SourceOutcome | null)[]): WorkState => ({
  step: 'finished',
  plan: PLAN,
  progress: { ...PROGRESS, sources, current: null },
  report: { ...REPORT, ...report },
})

async function setup(state: WorkState, api: Partial<TekaApi<File>> = {}) {
  const main = installFakeApi({ workState: () => Promise.resolve(state), ...api })
  render(<App />)
  await screen.findAllByRole('heading')
  return main
}

const page = () => document.body.textContent.replace(/\s/g, ' ')
const press = (name: string) => userEvent.click(screen.getByRole('button', { name }))
const action = () => vi.fn(() => Promise.resolve())

afterEach(cleanup)

describe('the preparation', () => {
  test('shows the archive and how much is unpacked, and can be stopped', async () => {
    const cancelWork = action()
    const { changeWork } = await setup(
      { step: 'preparing', progress: { stage: 'scanning', archive: null, size: 0, bytesDone: 0 } },
      { cancelWork },
    )
    expect(screen.getByRole('status').textContent).toBe('Дивлюся, що в папці…')
    const progress = {
      stage: 'unpacking' as const,
      archive: 'Сімʼя.zip',
      size: 2_000_000_000,
      bytesDone: 500_000_000,
    }
    changeWork({ step: 'preparing', progress })
    expect(screen.getByRole('status').textContent).toBe('Розпаковую «Сімʼя.zip»')
    expect(page()).toContain('25%500 МБ з 2 ГБ')
    changeWork({ step: 'preparing', progress: { ...progress, stage: 'downloading' } })
    expect(screen.getByRole('status').textContent).toBe('Завантажую з iCloud «Сімʼя.zip»…')
    await press(texts.preparing.cancel)
    expect(cancelWork).toHaveBeenCalledOnce()
  })

  test('without space on the disk says how much to free', async () => {
    const prepareAgain = action()
    const cancelWork = action()
    const state = {
      step: 'no-space' as const,
      need: 48_200_000_000,
      free: 12_600_000_000,
      cloudSize: 0,
    }
    const { changeWork } = await setup(state, { prepareAgain, cancelWork })
    expect(screen.getByRole('alert').textContent.replace(/\s/g, ' ')).toBe(
      'Щоб розпакувати архіви, потрібно 48,2 ГБ, а вільно лише 12,6 ГБ. Звільніть ще 35,6 ГБ і перевірте знову.',
    )
    expect(page()).toContain('12,6ГБ вільно на диску')
    changeWork({ ...state, cloudSize: 40_000_000_000 })
    expect(screen.getByRole('alert').textContent.replace(/\s/g, ' ')).toContain(
      'Щоб розпакувати архіви й завантажити файли з iCloud (40 ГБ), потрібно 48,2 ГБ',
    )
    await press(texts.noSpace.checkAgain)
    expect(prepareAgain).toHaveBeenCalledOnce()
    await press(texts.noSpace.back)
    expect(cancelWork).toHaveBeenCalledOnce()
  })
})

describe('the sending', () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }))
  afterEach(() => vi.useRealTimers())

  test('shows files, bytes, the current file and every topic', async () => {
    await setup(moving())
    expect(screen.getByRole('heading', { name: texts.moving.title })).toBeTruthy()
    expect(page()).toContain('24%112 з 340 файлів1,2 ГБ з 5 ГБ')
    expect(page()).toContain('Подорожі / Львів / Ніч / їжак.jpg')
    expect(page()).toContain('Подорожі12 з 200')
    expect(page()).toContain('Дача100 файлів, готово')
    expect(page()).not.toContain('МБ/с')
    expect(screen.getByText(texts.finished.outcomes.moved)).toBeTruthy()
    expect(screen.getByRole<HTMLProgressElement>('progressbar').position).toBeCloseTo(0.24)
  })

  test('says how fast it goes and how much time is left', async () => {
    await setup(moving({ pace: { bytesPerSecond: 4_200_000, secondsLeft: 7700 } }))
    expect(page().replace(/\s/g, ' ')).toContain('4,2 МБ/с, лишилося приблизно 2 год 10 хв')
  })

  test('counts down while Telegram asks to wait', async () => {
    const { changeWork } = await setup(moving())
    changeWork(moving({ wait: { reason: 'flood', until: Date.now() + 75_000 } }))
    expect(screen.getByRole('timer').textContent).toBe(texts.moving.waits.flood('1:15'))
    act(() => void vi.advanceTimersByTime(10_000))
    expect(screen.getByRole('timer').textContent).toBe(texts.moving.waits.flood('1:05'))
    changeWork(moving({ wait: { reason: 'no-connection', until: null } }))
    expect(screen.queryByRole('timer')).toBeNull()
    expect(screen.getByRole('status').textContent).toBe(texts.moving.offline)
    changeWork(moving({ wait: { reason: 'icloud', until: null } }))
    expect(page()).toContain('Завантажую з iCloud: Подорожі / Львів / Ніч / їжак.jpg')
    changeWork(moving())
    expect(screen.queryByText(texts.moving.offline)).toBeNull()
  })

  test('can be paused and resumed', async () => {
    vi.useRealTimers()
    const pauseUpload = action()
    const resumeUpload = action()
    const { changeWork } = await setup(moving(), { pauseUpload, resumeUpload })
    await press(texts.moving.pause)
    expect(pauseUpload).toHaveBeenCalledOnce()
    changeWork(moving({}, true))
    expect(screen.getByRole('heading', { name: texts.moving.paused })).toBeTruthy()
    // Nothing goes on until the owner says so, whatever Telegram has asked for.
    changeWork(moving({ wait: { reason: 'flood', until: Date.now() + 75_000 } }, true))
    expect(screen.queryByRole('timer')).toBeNull()
    expect(screen.getByText(texts.moving.pausing)).toBeTruthy()
    await press(texts.moving.resume)
    expect(resumeUpload).toHaveBeenCalledOnce()
  })

  test('can be cancelled, and then the first screen offers to go on', async () => {
    vi.useRealTimers()
    const abandonUpload = action()
    const { changeWork } = await setup(moving(), {
      abandonUpload,
      lastFolder: () => Promise.resolve(PHOTOS),
      unfinishedUpload: () =>
        Promise.resolve({ chatId: -1, chatTitle: 'Архів', fileCount: 340, sentFiles: 112 }),
    })
    await press(texts.moving.cancel)
    expect(abandonUpload).toHaveBeenCalledOnce()
    changeWork({ step: 'idle', problem: null })
    expect(await screen.findByRole('button', { name: texts.home.goOn })).toBeTruthy()
    expect(page()).toContain('Лишилося надіслати 228 файлів, ще 112 уже в Telegram')
  })
})

describe('the report', () => {
  test('of a complete work', async () => {
    const cancelWork = action()
    const { changeWork } = await setup(finished({}, [{ moved: true }, { moved: true }]), {
      cancelWork,
    })
    expect(screen.getByRole('heading', { name: texts.finished.titles['all-done'] })).toBeTruthy()
    expect(page()).toContain(texts.finished.tidy)
    expect(screen.queryByRole('button', { name: texts.finished.again })).toBeNull()
    await press(texts.finished.more)
    expect(cancelWork).toHaveBeenCalledOnce()
    changeWork({ step: 'idle', problem: null })
    expect(await screen.findByRole('heading', { name: texts.home.title })).toBeTruthy()
  })

  test('names what did not get to Telegram and what stays', async () => {
    const retryUpload = action()
    await setup(
      finished(
        {
          sentFiles: 338,
          recalledFiles: 0,
          failed: [
            { path: ['Подорожі', 'а.jpg'], reason: 'changed' },
            { path: ['Подорожі', 'б.pdf'], reason: 'topic-closed' },
          ],
          withoutPreview: [['Подорожі', 'в.heic']],
          withoutCaption: [['Подорожі', 'Море']],
        },
        [{ moved: false, reason: 'not-all-sent' }, { moved: true }],
      ),
      { retryUpload },
    )
    expect(screen.getByRole('heading', { name: texts.finished.titles.almost })).toBeTruthy()
    // 338 of 340 is not everything, so it is never shown as 100%.
    expect(page()).toContain('99%У Telegram 338 з 340 файлів.')
    expect(page()).toContain(`Сімʼя.zip${texts.finished.stays['not-all-sent']}`)
    expect(page()).toContain(`Дача${texts.finished.outcomes.moved}`)
    expect(screen.getByText(texts.finished.failedTitle(2))).toBeTruthy()
    expect(screen.getByText(texts.finished.reasons.changed)).toBeTruthy()
    expect(screen.getByText(texts.finished.reasons['topic-closed'])).toBeTruthy()
    expect(screen.getByText(texts.finished.withoutPreviewTitle(1))).toBeTruthy()
    expect(screen.getByText(texts.finished.withoutCaptionTitle(1))).toBeTruthy()
    expect(page()).toContain(texts.finished.remembers)
    await press(texts.finished.again)
    expect(retryUpload).toHaveBeenCalledOnce()
  })

  test.each<[string, Partial<UploadReport>]>([
    ['a file that has disappeared', { failed: [{ path: ['Дача', 'а'], reason: 'missing' }] }],
    ['something new in the folder', { changed: [['Нова']] }],
  ])('%s is not «everything», and there is nothing to send again', async (_name, report) => {
    await setup(finished(report, [{ moved: true }, { moved: true }]))
    expect(screen.getByRole('heading', { name: texts.finished.titles.almost })).toBeTruthy()
    expect(screen.queryByRole('button', { name: texts.finished.again })).toBeNull()
  })

  test('does not offer to repeat what a repeat cannot help', async () => {
    await setup(finished({}, [{ moved: false, reason: 'changed' }, { moved: true }]))
    expect(screen.queryByRole('heading', { name: texts.finished.titles['all-done'] })).toBeNull()
    expect(page()).toContain(texts.finished.stays.changed)
    expect(screen.queryByRole('button', { name: texts.finished.again })).toBeNull()
    expect(screen.getByRole('button', { name: texts.finished.toStart })).toBeTruthy()
  })

  test('names what could never be sent, even when all the rest is there', async () => {
    const plan: PlanSummary = {
      ...PLAN,
      warnings: [{ path: ['зламаний.zip'], reason: 'zip-damaged' }],
      leavesBehind: true,
    }
    await setup({ ...finished({}, [{ moved: true }, { moved: true }]), plan } as WorkState)
    expect(screen.queryByRole('heading', { name: texts.finished.titles['all-done'] })).toBeNull()
    expect(screen.getByRole('heading', { name: texts.finished.titles.almost })).toBeTruthy()
    const reason = screen.getByText(texts.plan.warningReasons['zip-damaged'])
    expect(reason.closest('details')?.open).toBe(true)
    expect(screen.getByText('зламаний.zip')).toBeTruthy()
  })

  test.each<UploadStop>(['topics-off', 'chat-gone', 'refused', 'crashed'])(
    'of a stopped work says why and can go on: %s',
    async (stoppedBy) => {
      const retryUpload = action()
      await setup(finished({ stoppedBy }, [null, null]), { retryUpload })
      expect(screen.getByRole('heading', { name: texts.finished.titles.stopped })).toBeTruthy()
      expect(screen.getByRole('alert').textContent).toBe(texts.finished.stops[stoppedBy])
      expect(page()).toContain(texts.finished.outcomes.waiting)
      await press(texts.finished.goOn)
      expect(retryUpload).toHaveBeenCalledOnce()
    },
  )

  test('names what is still waiting and what is new in the folder', async () => {
    const report: Partial<UploadReport> = {
      sentFiles: 337,
      stoppedBy: 'refused',
      waiting: [
        ['Сімʼя', '1.jpg'],
        ['Сімʼя', 'Море', '2.jpg'],
      ],
      changed: [['Дача', 'нове.jpg']],
    }
    await setup(finished(report, [null, { moved: false, reason: 'changed' }]))
    expect(screen.getByText('Ще не дійшла черга: 2 файли')).toBeTruthy()
    expect(screen.getByText('Сімʼя / Море / 2.jpg')).toBeTruthy()
    expect(screen.getAllByText(texts.finished.waiting)).toHaveLength(2)
    expect(screen.getByText('Зʼявилося або змінилося: 1')).toBeTruthy()
    expect(screen.getByText('Дача / нове.jpg').closest('details')?.open).toBe(true)
  })

  test('opens the folder in Finder', async () => {
    const showWorkFolder = action()
    await setup(finished({}, [{ moved: true }, { moved: true }]), { showWorkFolder })
    await press(texts.finished.showFolder)
    expect(showWorkFolder).toHaveBeenCalledOnce()
  })

  test('stays when the account is signed out, and leads to the sign-in and back', async () => {
    const { changeAccount } = await setup(finished({ stoppedBy: 'signed-out' }, [null, null]), {
      accountState: () => Promise.resolve({ step: 'signed-out', problem: 'ended' }),
    })
    expect(screen.getByRole('alert').textContent).toBe(texts.finished.stops['signed-out'])
    await press(texts.finished.signIn)
    expect(screen.getByRole('heading', { name: texts.account.signIn.title })).toBeTruthy()
    changeAccount(SIGNED_IN)
    expect(screen.getByRole('button', { name: texts.finished.goOn })).toBeTruthy()
  })
})
