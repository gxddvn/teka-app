import { describe, expect, test, vi } from 'vitest'
import type { PlanSummary, UploadProgress, UploadReport, WorkState } from '../core/types'
import { TEXTS, type Texts } from '../shared/texts'
import { uk as texts } from '../shared/texts/uk'
import { WorkWatch } from './work-watch'

const PLAN: PlanSummary = {
  sources: [],
  fileCount: 5,
  size: 50,
  sentFiles: 0,
  sentSize: 0,
  inCloud: { files: 0, bytes: 0 },
  changed: [],
  missing: [],
  split: [],
  skipped: [],
  warnings: [],
  leavesBehind: false,
  maxFileSize: 1000,
}
const PROGRESS: UploadProgress = {
  fileCount: 5,
  size: 50,
  done: { files: 0, bytes: 0 },
  topics: [],
  sources: [{ moved: true }],
  current: { topicId: 0, folder: ['Секрет'], name: 'паспорт.pdf' },
  wait: null,
  pace: null,
}
const REPORT: UploadReport = {
  sentFiles: 5,
  recalledFiles: 0,
  failed: [],
  waiting: [],
  changed: [],
  withoutPreview: [],
  withoutCaption: [],
  stoppedBy: null,
}
const IDLE: WorkState = { step: 'idle', problem: null }
const PREPARING: WorkState = {
  step: 'preparing',
  progress: { stage: 'unpacking', archive: 'Секрет.zip', size: 0, bytesDone: 0 },
}
const moving = (isPaused = false): WorkState => ({
  step: 'moving',
  sources: [],
  progress: PROGRESS,
  isPaused,
})
const finished = (report: Partial<UploadReport> = {}, plan: Partial<PlanSummary> = {}) =>
  ({
    step: 'finished',
    plan: { ...PLAN, ...plan },
    progress: PROGRESS,
    report: { ...REPORT, ...report },
  }) satisfies WorkState

function setup(isWatched = false, language: () => Texts = () => texts) {
  let awake = 0
  const notify = vi.fn()
  const keepAwake = vi.fn(() => {
    awake += 1
    return () => void (awake -= 1)
  })
  const prepareToNotify = vi.fn()
  const watch = new WorkWatch({
    keepAwake,
    isWatched: () => isWatched,
    prepareToNotify,
    notify,
    texts: language,
  })
  const follow = (...states: WorkState[]) => states.forEach((state) => watch.follow(state))
  return { follow, notify, prepareToNotify, keepAwake, isAwake: () => awake === 1 }
}

describe('sleep', () => {
  test('is held off while something is being done, and only once', () => {
    const { follow, isAwake, keepAwake } = setup()
    follow(IDLE)
    expect(isAwake()).toBe(false)
    follow(PREPARING, PREPARING)
    expect(isAwake()).toBe(true)
    follow({ step: 'plan', plan: PLAN })
    expect(isAwake()).toBe(false)
    follow(moving(), moving())
    expect(isAwake()).toBe(true)
    expect(keepAwake).toHaveBeenCalledTimes(2)
  })

  test.each<[string, WorkState]>([
    ['a pause', moving(true)],
    ['the end', finished()],
    ['a stop', finished({ stoppedBy: 'signed-out' })],
    ['an unforeseen error', finished({ stoppedBy: 'crashed' })],
    ['a cancelled sending', IDLE],
  ])('is allowed again after %s', (_name, state) => {
    const { follow, isAwake } = setup()
    follow(moving(), state)
    expect(isAwake()).toBe(false)
  })

  test('is held off again after a pause', () => {
    const { follow, isAwake } = setup()
    follow(moving(), moving(true), moving(true), moving())
    expect(isAwake()).toBe(true)
  })
})

describe('a notification', () => {
  test.each<[string, WorkState, WorkState, string, string]>([
    ['the end', moving(), finished(), 'Усе в Telegram', 'У Telegram 5 з 5 файлів.'],
    [
      'something that has stayed',
      moving(),
      finished({ sentFiles: 4 }, { leavesBehind: true }),
      'Майже все перенесено',
      `У Telegram 4 з 5 файлів. ${texts.notification.seeReport}`,
    ],
    [
      'a stop, even when it was paused',
      moving(true),
      finished({ sentFiles: 1, stoppedBy: 'signed-out' }),
      'Перенесення зупинилося',
      `У Telegram 1 з 5 файлів. ${texts.finished.stops['signed-out']}`,
    ],
    [
      'the plan',
      PREPARING,
      { step: 'plan', plan: PLAN },
      texts.notification.planReady,
      texts.notification.planHint,
    ],
    [
      'an empty plan',
      PREPARING,
      { step: 'plan', plan: { ...PLAN, fileCount: 0 } },
      texts.plan.emptyTitle,
      texts.notification.emptyHint,
    ],
    [
      'a full disk',
      PREPARING,
      { step: 'no-space', need: 2e9, free: 1e9, cloudSize: 0 },
      texts.noSpace.title,
      texts.noSpace.text({ need: 2e9, free: 1e9, cloudSize: 0 }),
    ],
    [
      'a folder that cannot be prepared',
      PREPARING,
      { step: 'idle', problem: 'read-only' },
      texts.notification.notPrepared,
      texts.home.problems['read-only'],
    ],
  ])('tells about %s', (_name, before, after, title, body) => {
    const { follow, notify } = setup()
    follow(before, after, after)
    expect(notify).toHaveBeenCalledExactlyOnceWith({ title, body })
  })

  test('comes in the language that is chosen by then', () => {
    let language: Texts = texts
    const { follow, notify } = setup(false, () => language)
    follow(moving())
    language = TEXTS.mac.en
    follow(finished())
    expect(notify).toHaveBeenCalledExactlyOnceWith({
      title: 'Everything is in Telegram',
      body: '5 of 5 files in Telegram.',
    })
  })

  test('is asked for when the work begins, not when it ends', () => {
    const { follow, prepareToNotify } = setup(true)
    follow(IDLE)
    expect(prepareToNotify).not.toHaveBeenCalled()
    follow(PREPARING, PREPARING)
    expect(prepareToNotify).toHaveBeenCalledOnce()
  })

  test('does not come while the owner looks at the window', () => {
    const { follow, notify } = setup(true)
    follow(moving(), finished())
    expect(notify).not.toHaveBeenCalled()
  })

  test('does not come for what the owner has done', () => {
    const { follow, notify } = setup()
    follow(PREPARING, IDLE, moving(), moving(true), IDLE, finished(), IDLE)
    expect(notify).not.toHaveBeenCalled()
  })
})
