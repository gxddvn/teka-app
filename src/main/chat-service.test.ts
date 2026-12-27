import { join } from 'node:path'
import { expect, test } from 'vitest'
import { ConnectionLostError, FloodWaitError, SignedOutError } from '../core/telegram'
import { FakeTelegram } from '../testing/fake-telegram'
import { memoryLog } from '../testing/memory-log'
import { makeTempDir } from '../testing/temp-dir'
import { ChatService } from './chat-service'
import { SettingsStore } from './settings'

async function setup() {
  const settings = new SettingsStore(join(await makeTempDir(), 'settings.json'))
  const telegram = new FakeTelegram()
  const family = telegram.addChat({ title: 'Сімейний архів' })
  const news = telegram.addChat({ title: 'Новини', kind: 'channel', hasTopics: false })
  const log = memoryLog()
  const launch = () =>
    new ChatService({ account: { use: (work) => work(telegram) }, settings, log })
  return { settings, telegram, family, news, launch, chats: launch() }
}

test('lists only the groups that this account has created', async () => {
  const { chats, telegram } = await setup()
  telegram.addChat({ title: 'Дача', kind: 'basic-group', hasTopics: false })
  telegram.addChat({ title: 'Робота', isMine: false })
  const result = await chats.list()
  expect(result.ok && result.chats.map(({ title }) => title)).toEqual(['Сімейний архів', 'Дача'])
})

test('nothing is chosen at first', async () => {
  const { chats, telegram } = await setup()
  await expect(chats.selected()).resolves.toEqual({ ok: true, chat: null })
  expect(telegram.calls).toEqual([])
})

test('the choice survives a restart, even when the group got another name', async () => {
  const { chats, telegram, family, launch } = await setup()
  await chats.select(family.id)
  telegram.updateChat(family.id, { title: 'Архів Ковалів' })
  await expect(launch().selected()).resolves.toMatchObject({ chat: { title: 'Архів Ковалів' } })
})

test('says so when the account is not in the chat any more', async () => {
  const { chats, telegram, family, news, settings } = await setup()
  await chats.select(family.id)
  telegram.removeChat(family.id)
  await expect(chats.selected()).resolves.toEqual({ ok: false, problem: 'chat-gone' })
  telegram.removeChat(news.id)
  await expect(chats.select(news.id)).resolves.toEqual({ ok: false, problem: 'chat-gone' })
  await expect(settings.read()).resolves.toMatchObject({ lastChatId: family.id })
})

test('a group that got another id is remembered under the new one', async () => {
  const { telegram, family, settings, launch } = await setup()
  const OLD_ID = -7
  await settings.update({ lastChatId: OLD_ID })
  const getChat = telegram.getChat.bind(telegram)
  telegram.getChat = (id) => getChat(id === OLD_ID ? family.id : id)
  await expect(launch().selected()).resolves.toMatchObject({ chat: { id: family.id } })
  await expect(settings.read()).resolves.toMatchObject({ lastChatId: family.id })
})

test('lists topics of the chat', async () => {
  const { chats, telegram, family } = await setup()
  telegram.addTopic(family.id, { title: 'Фото' })
  await expect(chats.topics(family.id)).resolves.toMatchObject({
    ok: true,
    topics: [{ title: 'Фото' }, { title: 'General' }],
  })
})

test.each([
  [new ConnectionLostError(), 'no-connection'],
  [new FloodWaitError(5), 'too-many'],
  [new SignedOutError(), 'signed-out'],
  [new Error('boom'), 'failed'],
])('a failed request is a problem, not a crash: %s', async (error, problem) => {
  const { chats, telegram, family } = await setup()
  telegram.failNext('listChats', error)
  await expect(chats.list()).resolves.toEqual({ ok: false, problem })
  telegram.failNext('getChat', error)
  await expect(chats.select(family.id)).resolves.toEqual({ ok: false, problem })
  telegram.failNext('listTopics', error)
  await expect(chats.topics(family.id)).resolves.toEqual({ ok: false, problem })
})
