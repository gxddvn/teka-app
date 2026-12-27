import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import { FloodWaitError } from '../core/telegram'
import { FakeAccount } from '../testing/fake-account'
import type { FakeTelegram } from '../testing/fake-telegram'
import { openTelegramOnDisk } from '../testing/telegram-on-disk'
import { stayInBackground } from './background'
import type { Connect } from './telegram/connection'

/** How long the made-up phone takes to scan the code. */
const SCAN_DELAY_MS = 4000
const MESSAGES_BETWEEN_WAITS = 8

export interface Demo {
  connect: Connect
  /** With `TEKA_DEMO=no-space` the first look at the disk finds almost nothing free. */
  freeSpace: (real: number) => number
}

/**
 * Replaces Telegram with a fake one, to look at the screens without an account.
 * Keeps its data apart from the real app and does not touch the Keychain.
 */
export function startDemo(): Demo {
  const dataFolder = join(app.getPath('temp'), 'teka-demo')
  app.setPath('userData', dataFolder)
  app.commandLine.appendSwitch('use-mock-keychain')
  if (process.env['TEKA_HIDDEN']) stayInBackground()

  mkdirSync(dataFolder, { recursive: true })
  // Like the real one, it remembers what was sent, so an upload can go on after a restart.
  const { telegram, isNew } = openTelegramOnDisk(join(dataFolder, 'telegram.json'), {
    latencyMs: 300,
    bytesPerSecond: 3_000_000,
  })
  if (isNew) addChats(telegram)

  // From time to time the server asks to wait, as the real one does.
  const send = telegram.send.bind(telegram)
  let sent = 0
  telegram.send = (...args) => {
    sent += 1
    if (sent % MESSAGES_BETWEEN_WAITS === 0) telegram.failNext('send', new FloodWaitError(6))
    return send(...args)
  }

  const account = new FakeAccount(telegram)
  account.password = '1234'
  account.passwordHint = '1234'

  let isDiskFull = process.env['TEKA_DEMO'] === 'no-space'

  return {
    freeSpace: (real) => {
      const free = isDiskFull ? 120_000_000 : real
      isDiskFull = false
      return free
    },
    connect: async (key, session) => {
      // The fake server forgets the devices between launches, but the saved session must work.
      if (session !== null) account.devices.add(session)
      const connection = await account.connect(key, session)
      return {
        ...connection,
        signInWithQr: (options) =>
          connection.signInWithQr({
            ...options,
            onCode: (link) => {
              options.onCode(link)
              setTimeout(() => account.scanCode(), SCAN_DELAY_MS)
            },
          }),
      }
    },
  }
}

function addChats(telegram: FakeTelegram): void {
  telegram.addChat({ id: -1001, title: 'Сімейний архів' })
  telegram.addTopic(-1001, { title: 'Відео' })
  telegram.addTopic(-1001, { title: 'Фото' })
  telegram.addTopic(-1001, { title: 'Фото' })
  telegram.addTopic(-1001, { title: 'Документи', isClosed: true })
  telegram.addChat({ id: -1002, title: 'Сусіди', hasTopics: false })
  telegram.addChat({
    id: -1003,
    title: 'Новини району',
    kind: 'channel',
    isMine: false,
    hasTopics: false,
  })
  telegram.addChat({ id: -1004, title: 'Дача', kind: 'basic-group', hasTopics: false })
  telegram.addChat({ id: -1005, title: 'Робота', isMine: false, canManageTopics: false })
  telegram.addChat({ id: -1006, title: 'Клуб мандрівників', isMine: false })
}
