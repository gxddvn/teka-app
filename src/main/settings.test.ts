import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { makeTempDir, writeTree } from '../testing/temp-dir'
import { SettingsStore } from './settings'

test('remembers the folder and the chat between launches', async () => {
  const dir = join(await makeTempDir(), 'Teka')
  const store = new SettingsStore(join(dir, 'settings.json'))
  await store.update({ lastFolder: '/Users/me/Фото' })
  await store.update({ lastChatId: -1001234567890 })
  await store.update({ language: 'en' })
  const next = new SettingsStore(join(dir, 'settings.json'))
  await expect(next.read()).resolves.toEqual({
    lastFolder: '/Users/me/Фото',
    lastChatId: -1001234567890,
    language: 'en',
  })
  await expect(readdir(dir)).resolves.toEqual(['settings.json'])
})

test('changes made at the same time do not erase each other', async () => {
  const store = new SettingsStore(join(await makeTempDir(), 'settings.json'))
  await Promise.all([store.update({ lastFolder: '/a' }), store.update({ lastChatId: -5 })])
  await expect(store.read()).resolves.toEqual({
    lastFolder: '/a',
    lastChatId: -5,
    language: null,
  })
})

test.each(['', '{ broken', 'null', '[]', '{"lastFolder": 5, "lastChatId": "x", "language": "de"}'])(
  'gives the defaults for a broken file: %s',
  async (content) => {
    const dir = await makeTempDir()
    await writeTree(dir, { 'settings.json': content })
    const store = new SettingsStore(join(dir, 'settings.json'))
    await expect(store.read()).resolves.toEqual({
      lastFolder: null,
      lastChatId: null,
      language: null,
    })
  },
)
