import { describe, expect, test } from 'vitest'
import { FakeTelegram } from '../testing/fake-telegram'
import { ConnectionLostError, type TelegramTopic } from './telegram'
import { ChatTopics, topicMatcher } from './topic-match'

const topic = (changes: Partial<TelegramTopic>): TelegramTopic => ({
  id: 10,
  title: 'Фото',
  isClosed: false,
  createdAt: 1000,
  lastMessageId: 10,
  ...changes,
})

test('a title without a topic is new', () => {
  const match = topicMatcher([topic({ title: 'Фото 2' })])
  expect(match('Фото')).toEqual({ state: 'new', topic: null, hasTwins: false })
})

test.each([
  ['the same title', 'Їжа й кава', 'Їжа й кава'],
  ['another Unicode form', 'Їжа й кава', 'Їжа й кава'.normalize('NFD')],
  ['outer spaces', 'Їжа й кава', ' Їжа й кава '],
])('finds a topic by %s', (_name, folder, title) => {
  const existing = topic({ title })
  expect(topicMatcher([existing])(folder)).toEqual({
    state: 'existing',
    topic: existing,
    hasTwins: false,
  })
})

test('the case of letters matters, as it does for folders', () => {
  expect(topicMatcher([topic({ title: 'фото' })])('Фото').state).toBe('new')
})

test('takes the older of two topics with one title and tells about the other', () => {
  const older = topic({ id: 11, createdAt: 1000 })
  const newer = topic({ id: 10, createdAt: 2000 })
  for (const topics of [
    [older, newer],
    [newer, older],
  ]) {
    expect(topicMatcher(topics)('Фото')).toEqual({
      state: 'existing',
      topic: older,
      hasTwins: true,
    })
  }
})

test('a closed topic is reported, but an open one with the same title is better', () => {
  const closed = topic({ id: 11, isClosed: true, createdAt: 1000 })
  const open = topic({ id: 12, createdAt: 2000 })
  expect(topicMatcher([closed])('Фото')).toMatchObject({ state: 'closed', topic: closed })
  expect(topicMatcher([closed, open])('Фото')).toMatchObject({ state: 'existing', topic: open })
})

describe('during an upload', () => {
  function setup() {
    const telegram = new FakeTelegram()
    const { id } = telegram.addChat()
    const titles = () => telegram.topicsOf(id).map(({ title }) => title)
    return { telegram, id, titles }
  }

  test('a second launch makes no duplicates', async () => {
    const { telegram, id, titles } = setup()
    const first = await new ChatTopics(telegram, id).open('Їжа')
    const second = await new ChatTopics(telegram, id).open('Їжа')
    expect(second.topic).toEqual(first.topic)
    expect(titles()).toEqual(['General', 'Їжа'])
  })

  test('the list is asked only once', async () => {
    const { telegram, id } = setup()
    const topics = new ChatTopics(telegram, id)
    for (const title of ['А', 'Б', 'А']) await topics.open(title)
    expect(telegram.calls).toEqual(['listTopics', 'createTopic', 'createTopic'])
  })

  test('a topic whose creation got no answer is found, not made again', async () => {
    const { telegram, id, titles } = setup()
    const topics = new ChatTopics(telegram, id)
    telegram.loseNextAnswer('createTopic')
    await expect(topics.open('Їжа')).rejects.toThrow(ConnectionLostError)
    await expect(topics.open('Їжа')).resolves.toMatchObject({ state: 'existing' })
    expect(titles()).toEqual(['General', 'Їжа'])
  })

  test('more topics than one page are all seen', async () => {
    const { telegram, id } = setup()
    for (let index = 0; index < 250; index += 1) telegram.addTopic(id, { title: String(index) })
    await expect(new ChatTopics(telegram, id).open('0')).resolves.toMatchObject({
      state: 'existing',
    })
  })
})
