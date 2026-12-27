import { expect, test } from 'vitest'
import { runDuplicateProbe, type ProbeState } from './duplicate-probe'
import { FakeTelegram } from './fake-telegram'

const HOUR = 3_600_000

test('the probe repeats every message once, when its time has come', async () => {
  const telegram = new FakeTelegram()
  const { id: chatId } = telegram.addChat()
  let time = 0
  let saved: ProbeState | null = null
  const launch = async () => {
    const lines: string[] = []
    await runDuplicateProbe({
      telegram,
      chatId,
      saved,
      save: (state) => {
        saved = structuredClone(state)
        return Promise.resolve()
      },
      log: (line) => lines.push(line),
      now: () => time,
    })
    return lines
  }
  const inTopic = () => telegram.messagesIn(chatId, 'Проба Teka').length

  expect((await launch()).slice(0, 5)).toEqual([
    'the topic shows what was sent: yes',
    'the newest message is known: yes',
    'a message is not a topic: yes',
    'at once, text: refused as a duplicate (0 min later)',
    'at once, document: refused as a duplicate (0 min later)',
  ])
  expect(inTopic()).toBe(6)

  time = HOUR
  expect((await launch())[2]).toBe('1 hour, text: refused as a duplicate (60 min later)')
  time = 25 * HOUR
  telegram.forgetRandomIds()
  expect((await launch())[4]).toMatch(/^24 hours, text: A SECOND MESSAGE/)
  expect(inTopic()).toBe(8)

  // Nothing is left to do.
  await launch()
  expect(inTopic()).toBe(8)
})
