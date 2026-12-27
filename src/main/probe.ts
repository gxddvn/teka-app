import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app } from 'electron'
import { runDuplicateProbe, type ProbeState } from '../testing/duplicate-probe'
import { AppKeyStore } from './app-key'
import { SecretFile, type Cipher } from './secret-file'
import { SettingsStore } from './settings'
import type { Connect } from './telegram/connection'
import { writePrivateFile } from './write-file'

/**
 * `pnpm probe` (TEKA-025): sends a few tiny messages to the topic «Проба Teka» of the chosen
 * group, with the session that the app has saved. Reads the data of the app and changes nothing
 * in it, except for a file of its own. Only with the word of the owner, and with Teka closed.
 */
export async function startProbe(connect: Connect, cipher: Cipher): Promise<void> {
  const dataFile = (name: string) => join(app.getPath('userData'), name)
  const readOnly: Cipher = {
    ...cipher,
    decrypt: async (data) => ({ ...(await cipher.decrypt(data)), isOutdated: false }),
  }
  const key = await new AppKeyStore(new SecretFile(dataFile('telegram-key.bin'), readOnly)).read()
  const session = await new SecretFile(dataFile('telegram-session.bin'), readOnly).read()
  const { lastChatId } = await new SettingsStore(dataFile('settings.json')).read()
  if (!key || session === null || lastChatId === null) {
    throw new Error('Teka has no account or no group yet')
  }

  const file = dataFile('probe.json')
  const saved = await readFile(file, 'utf8').then(
    (text) => JSON.parse(text) as ProbeState,
    () => null,
  )
  const connection = await connect(key, session)
  try {
    const { telegram } = connection
    // After a launch the library knows no chats; this teaches it how to reach the group.
    const chat = await telegram.getChat(lastChatId)
    if (!chat?.isMine || !chat.hasTopics) throw new Error('The chosen group does not fit')
    await runDuplicateProbe({
      telegram,
      chatId: lastChatId,
      saved,
      save: (state) => writePrivateFile(file, `${JSON.stringify(state, null, 2)}\n`),
      log: (line) => console.info(`probe: ${line}`),
    })
  } finally {
    await connection.close()
  }
}
