import { readdir, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { checkRootFolder } from '../core/root-folder'
import { ConnectionLostError, FloodWaitError, TelegramRefusal } from '../core/telegram'
import { uploadRules } from '../core/upload-rules'
import { eventually } from '../testing/eventually'
import { FakeAccount } from '../testing/fake-account'
import { fakeCipher } from '../testing/fake-cipher'
import { memoryRecord } from '../testing/memory-record'
import { memoryJournal } from '../testing/state'
import { makeTempDir, writeTree } from '../testing/temp-dir'
import { buildZip, UTF8_FLAG } from '../testing/zip-builder'
import { AccountService } from './account-service'
import { AppKeyStore } from './app-key'
import { ChatService } from './chat-service'
import { LogFile } from './log-file'
import { SecretFile } from './secret-file'
import { SettingsStore } from './settings'
import { StateLog } from './state-log'
import { WorkService } from './work-service'

/** Made up: none of these has ever been given to anybody. */
const API_ID = '1234567'
const API_HASH = '0123456789abcdef0123456789abcdef'
const PASSWORD = 'Кіт-Мурчик-1987'
const HINT = 'імʼя кота'
const PHONE = '380501234567'
const OWNER = 'Оля Коваль'
const GROUP = 'Сімейний архів'
const NAMES = ['Паспорти', 'скан.pdf', 'Дача', 'город.jpg', 'Лікарня', 'аналізи.txt', 'порожній']

const file = (name: string) => ({ name, data: name, flags: UTF8_FLAG })

/** The whole app without its window, put together as in `index.ts`, with a log on the disk. */
async function setup() {
  const dir = await makeTempDir()
  const root = join(dir, 'Архів родини')
  await writeTree(root, {
    'Паспорти.zip': buildZip([file('скан.pdf')]),
    'Дача/город.jpg': 'x',
    'Дача/порожній.txt': '',
    'Лікарня/аналізи.txt': 'y',
  })
  const server = new FakeAccount()
  Object.assign(server, { password: PASSWORD, passwordHint: HINT, name: OWNER })
  const chat = server.telegram.addChat({ title: GROUP })

  const log = new LogFile(join(dir, 'logs'))
  const stateLog = new StateLog(log)
  const account = new AccountService({
    keys: new AppKeyStore(new SecretFile(join(dir, 'key.bin'), fakeCipher())),
    session: new SecretFile(join(dir, 'session.bin'), fakeCipher()),
    connect: server.connect,
    onChange: (state) => stateLog.account(state),
    log,
  })
  const settings = new SettingsStore(join(dir, 'settings.json'))
  const chats = new ChatService({ account, settings, log })
  const journal = memoryJournal()
  const work = new WorkService({
    account,
    currentFolder: () => checkRootFolder(root),
    rules: () => uploadRules(),
    freeSpace: () => Promise.resolve(1e12),
    record: memoryRecord(),
    journal: () => journal,
    makePreview: () => Promise.resolve(null),
    makeThumbnail: () => Promise.resolve(null),
    describeParts: ({ name, parts }) => ({ text: `${name}: ${parts}`, variants: [] }),
    pause: () => Promise.resolve(),
    onChange: (state) => stateLog.work(state),
    log,
  })
  const readLog = async () => {
    const files = await readdir(join(dir, 'logs'))
    const texts = files.map((name) => readFile(join(dir, 'logs', name), 'utf8'))
    return (await Promise.all(texts)).join('\n')
  }
  return { root, server, chat, account, chats, work, readLog }
}

test('the log of a sign-in and a whole upload with all kinds of trouble has no secrets', async () => {
  const { root, server, chat, account, chats, work, readLog } = await setup()
  const { telegram } = server
  const until = (act: () => void) => eventually(act)
  const session = () => [...server.devices].at(-1) ?? 'no session'
  /** The worst that a library may write into its error. */
  const talkative = () =>
    new Error(
      `auth.checkPassword ${API_ID}:${API_HASH} +${PHONE} ${PASSWORD} ${session()} ${root}/Дача/город.jpg\n    at ${GROUP} (${root}/скан.pdf:1:1)`,
    )

  // The sign-in: without a network, then with a wrong password, then a good one.
  await account.start()
  server.isOnline = false
  await account.saveKey(API_ID, API_HASH)
  await until(() => expect(account.state()).toMatchObject({ problem: 'failed' }))
  server.isOnline = true
  void account.signIn()
  await until(() => expect(account.state().step).toBe('qr'))
  server.renewCode()
  server.scanCode()
  await until(() => expect(account.state().step).toBe('password'))
  account.sendPassword(`${PASSWORD}?`)
  await until(() => expect(account.state()).toMatchObject({ step: 'password', wrong: true }))
  account.sendPassword(PASSWORD)
  await until(() => expect(account.state().step).toBe('signed-in'))

  telegram.failNext('listChats', talkative())
  await expect(chats.list()).resolves.toMatchObject({ ok: false })
  await chats.select(chat.id)

  // The upload: a wait, a lost line, a refusal, and then an error that nobody has foreseen.
  work.prepare(chat.id)
  await until(() => expect(work.state().step).toBe('plan'))
  await rm(join(root, 'Лікарня/аналізи.txt'))
  telegram.failNext('createTopic', new ConnectionLostError({ cause: talkative() }))
  telegram.failNext('send', new FloodWaitError(30))
  telegram.failNext('send', new TelegramRefusal('MEDIA_INVALID'))
  work.begin(chat.id)
  await until(() => expect(work.state().step).toBe('finished'))
  telegram.failNext('getChat', talkative())
  work.retry()
  await until(() =>
    expect(work.state()).toMatchObject({ step: 'finished', report: { stoppedBy: 'crashed' } }),
  )
  work.retry()
  await until(() =>
    expect(work.state()).toMatchObject({ step: 'finished', report: { stoppedBy: null } }),
  )
  await work.cancel()
  telegram.failNext('getChat', talkative())
  await chats.selected()
  const lastSession = session()
  expect(lastSession).toMatch(/^fake-session-/)
  await account.signOut()

  const log = await readLog()
  // It has nothing to hide…
  const secrets = [API_ID, API_HASH, PASSWORD, HINT, PHONE, lastSession, 'fake-session', 'tg://']
  const names = [...NAMES, OWNER, 'Оля', GROUP, root, 'Архів родини', String(chat.id)]
  for (const text of [...secrets, ...names]) expect(log).not.toContain(text)
  // A Ukrainian letter can only come from a name: the log itself is in English.
  expect(log).not.toMatch(/[а-яіїєґ]/i)
  // …and is worth reading.
  for (const line of [
    'Account: signed-out (failed)',
    'Account: password (wrong)',
    'Account: signed-in',
    'Work: plan of 3 files',
    'left out: 1 empty',
    'Upload: flood wait of 30 s',
    'Upload: no-connection wait of 1 s',
    'Upload: ConnectionLostError ← Error',
    'Upload: TelegramRefusal MEDIA_INVALID',
    'failed: 1 missing',
    'The upload has failed: Error',
    'Work: finished (crashed)',
    'Telegram has not told about chats: Error',
  ]) {
    expect(log).toContain(line)
  }
})
