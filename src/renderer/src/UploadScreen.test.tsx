import { act, cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { UploadProgress, UploadReport, UploadStop } from '../../core/types'
import { texts } from '../../shared/texts'
import { App } from './App'
import { installFakeApi } from './testing/fake-api'

const PROGRESS: UploadProgress = {
  fileCount: 340,
  size: 5_000_000_000,
  filesDone: 12,
  bytesDone: 1_200_000_000,
  current: { topic: 'Подорожі', folder: ['Львів', 'Ніч'], name: 'їжак.jpg' },
  wait: null,
}

const REPORT: UploadReport = {
  sentFiles: 340,
  failed: [],
  withoutPreview: [],
  withoutCaption: [],
  stoppedBy: null,
}

const page = () => document.body.textContent.replace(/\s/g, ' ')

beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }))
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

test('shows files, bytes, the current file and its folder', async () => {
  installFakeApi({ uploadState: () => Promise.resolve({ step: 'running', progress: PROGRESS }) })
  render(<App />)
  await screen.findByRole('heading', { name: texts.upload.running })
  expect(page()).toContain('12 з 340 файлів')
  expect(page()).toContain('1,2 ГБ з 5 ГБ')
  expect(page()).toContain('Подорожі / Львів / Ніч')
  expect(page()).toContain('їжак.jpg')
  const bar = screen.getByRole<HTMLProgressElement>('progressbar')
  expect(bar.position).toBeCloseTo(0.24)
})

test('counts down while Telegram asks to wait', async () => {
  const wait = { reason: 'flood' as const, until: Date.now() + 75_000 }
  const { changeUpload } = installFakeApi()
  render(<App />)
  await screen.findByRole('heading', { name: texts.folder.emptyTitle })
  changeUpload({ step: 'running', progress: { ...PROGRESS, wait } })
  expect(screen.getByRole('timer').textContent).toBe(texts.upload.waits.flood('1:15'))
  act(() => void vi.advanceTimersByTime(10_000))
  expect(screen.getByRole('timer').textContent).toBe(texts.upload.waits.flood('1:05'))
  changeUpload({
    step: 'running',
    progress: { ...PROGRESS, wait: { reason: 'no-connection', until: null } },
  })
  expect(screen.queryByRole('timer')).toBeNull()
  expect(screen.getByText(texts.upload.offline)).toBeTruthy()
  changeUpload({ step: 'running', progress: PROGRESS })
  expect(screen.queryByText(texts.upload.offline)).toBeNull()
})

test('the report names what did not get to Telegram, and goes away on request', async () => {
  const closeReport = vi.fn(() => Promise.resolve())
  const { changeUpload } = installFakeApi({ closeReport })
  render(<App />)
  changeUpload({
    step: 'finished',
    progress: { ...PROGRESS, filesDone: 340 },
    report: {
      ...REPORT,
      sentFiles: 338,
      failed: [
        { path: ['Фото', 'а.jpg'], reason: 'changed' },
        { path: ['Документи', 'б.pdf'], reason: 'topic-closed' },
      ],
      withoutPreview: [['Фото', 'в.heic']],
      withoutCaption: [['Фото', 'Море']],
    },
  })
  expect(screen.getByRole('heading', { name: texts.upload.done })).toBeTruthy()
  expect(page()).toContain('Надіслано 338 з 340 файлів.')
  expect(screen.getByText(texts.upload.failedTitle(2))).toBeTruthy()
  expect(screen.getByText(texts.upload.reasons.changed)).toBeTruthy()
  expect(screen.getByText(texts.upload.reasons['topic-closed'])).toBeTruthy()
  expect(screen.getByText(texts.upload.withoutPreviewTitle(1))).toBeTruthy()
  expect(screen.getByText(texts.upload.withoutCaptionTitle(1))).toBeTruthy()

  vi.useRealTimers()
  await userEvent.click(screen.getByRole('button', { name: texts.upload.toPlan }))
  expect(closeReport).toHaveBeenCalledOnce()
  changeUpload({ step: 'idle' })
  expect(await screen.findByRole('heading', { name: texts.folder.emptyTitle })).toBeTruthy()
})

test.each<UploadStop>(['topics-off', 'signed-out', 'refused'])(
  'an upload that was stopped says why: %s',
  (stoppedBy) => {
    const { changeUpload } = installFakeApi()
    render(<App />)
    changeUpload({ step: 'finished', progress: PROGRESS, report: { ...REPORT, stoppedBy } })
    expect(screen.getByRole('heading', { name: texts.upload.stopped })).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toBe(texts.upload.stops[stoppedBy])
  },
)

test('the report stays even when the account is signed out', () => {
  const { changeUpload, changeAccount } = installFakeApi()
  render(<App />)
  changeUpload({
    step: 'finished',
    progress: PROGRESS,
    report: { ...REPORT, stoppedBy: 'signed-out' },
  })
  changeAccount({ step: 'signed-out', problem: 'ended' })
  expect(screen.getByRole('heading', { name: texts.upload.stopped })).toBeTruthy()
})
