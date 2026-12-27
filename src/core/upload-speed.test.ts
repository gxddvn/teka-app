import { expect, test } from 'vitest'
import { buildPlan } from './plan'
import type { TopicFile, Source } from './types'
import { secondsLeft, SpeedMeter } from './upload-speed'
import { uploadRules } from './upload-rules'

const MB = 1_000_000

test('the speed is that of the last minute of uploading', () => {
  const meter = new SpeedMeter()
  expect(meter.bytesPerSecond).toBeNull()
  meter.add(60 * MB, 60_000, 60 * MB)
  expect(meter.bytesPerSecond).toBe(MB)
  for (let second = 0; second < 60; second += 1) meter.add(5 * MB, 1000, 300 * MB)
  expect(meter.bytesPerSecond).toBe(5 * MB)
})

test('small files count only until a big one has shown the real speed', () => {
  const meter = new SpeedMeter()
  meter.add(1000, 500, 1000)
  expect(meter.bytesPerSecond).toBe(2000)
  meter.add(4 * MB, 1000, 4 * MB)
  meter.add(1000, 500, 1000)
  expect(meter.bytesPerSecond).toBe(4 * MB)
})

test('nothing is counted without bytes or time', () => {
  const meter = new SpeedMeter()
  meter.add(0, 100, MB)
  meter.add(100, 0, MB)
  expect(meter.bytesPerSecond).toBeNull()
})

test('a file takes the time of its bytes or of its messages, whichever is longer', () => {
  const file = (name: string, size: number, folder: string[] = []): TopicFile => ({
    folder,
    name,
    size,
    diskPath: `/${name}`,
    modifiedAt: 0,
    place: name,
  })
  const files = [
    // 10 s of bytes.
    file('кіно.avi', 20 * MB),
    // 2 messages.
    file('фото.jpg', 1000),
    // A note and two pieces are 3 messages, but the bytes take 40 s.
    file('архів.7z', 80 * MB),
    // Its caption is one more message.
    file('лист.txt', 10, ['Папка']),
  ]
  const topics = [{ name: 'А', title: 'А', files }]
  const source: Source = {
    kind: 'folder',
    name: 'А',
    diskPath: '/А',
    size: 0,
    modifiedAt: 0,
    topics,
  }
  const rules = { ...uploadRules(), maxFileSize: 50 * MB, partSize: 50 * MB }
  const plan = buildPlan([source], rules)
  const input = { plan, bytesPerSecond: 2 * MB, messageGap: 1, partSize: 50 * MB }
  const nothing = { isPassed: () => false, bytesThere: () => 0 }
  expect(secondsLeft({ ...input, ...nothing })).toBe(10 + 2 + 40 + 2)
  expect(
    secondsLeft({
      ...input,
      isPassed: ({ name }) => name === 'фото.jpg',
      bytesThere: ({ name }) => (name === 'кіно.avi' ? 15 * MB : 0),
    }),
  ).toBe(2.5 + 40 + 2)
})
