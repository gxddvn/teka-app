import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { makeTempDir, writeTree } from '../testing/temp-dir'
import { SettingsStore } from './settings'

test('remembers the folder between launches', async () => {
  const dir = join(await makeTempDir(), 'Teka')
  await new SettingsStore(join(dir, 'settings.json')).write({ lastFolder: '/Users/me/Фото' })
  const next = new SettingsStore(join(dir, 'settings.json'))
  await expect(next.read()).resolves.toEqual({ lastFolder: '/Users/me/Фото' })
  await expect(readdir(dir)).resolves.toEqual(['settings.json'])
})

test.each(['', '{ broken', 'null', '[]', '{"lastFolder": 5}'])(
  'gives the defaults for a broken file: %s',
  async (content) => {
    const dir = await makeTempDir()
    await writeTree(dir, { 'settings.json': content })
    const store = new SettingsStore(join(dir, 'settings.json'))
    await expect(store.read()).resolves.toEqual({ lastFolder: null })
  },
)
