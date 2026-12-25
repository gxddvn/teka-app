import { join } from 'node:path'
import { app } from 'electron'
import { FakeAccount } from '../testing/fake-account'
import { FakeTelegram } from '../testing/fake-telegram'
import type { Connect } from './telegram/connection'

/** How long the made-up phone takes to scan the code. */
const SCAN_DELAY_MS = 4000

export interface Demo {
  connect: Connect
}

/**
 * Replaces Telegram with a fake one, to look at the screens without an account.
 * Keeps its data apart from the real app and does not touch the Keychain.
 */
export function startDemo(): Demo {
  app.setPath('userData', join(app.getPath('temp'), 'teka-demo'))
  app.commandLine.appendSwitch('use-mock-keychain')

  const telegram = new FakeTelegram({ latencyMs: 300 })
  telegram.addChat({ id: -1001, title: 'Сімейний архів' })
  telegram.addTopic(-1001, { title: 'Відео' })
  telegram.addTopic(-1001, { title: 'Фото' })
  telegram.addTopic(-1001, { title: 'Фото' })
  telegram.addTopic(-1001, { title: 'Документи', isClosed: true })
  telegram.addChat({ id: -1002, title: 'Сусіди', hasTopics: false })
  telegram.addChat({ id: -1003, title: 'Новини району', kind: 'channel', hasTopics: false })
  telegram.addChat({ id: -1004, title: 'Дача', kind: 'basic-group', hasTopics: false })
  telegram.addChat({ id: -1005, title: 'Робота', canManageTopics: false })
  telegram.addChat({ id: -1006, title: 'Клуб мандрівників', canSendFiles: false })

  const account = new FakeAccount(telegram)
  account.password = '1234'
  account.passwordHint = '1234'

  return {
    connect: async (key, session) => {
      // The fake server forgets everything between launches, but the saved session must work.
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
