import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test, vi } from 'vitest'
import { makeTempDir, writeTree } from '../testing/temp-dir'
import { FolderService } from './folder-service'
import { SettingsStore } from './settings'

async function setup() {
  const dir = await makeTempDir()
  await writeTree(dir, { 'Фото/': '', 'Відео/': '', 'file.txt': 'x' })
  const settings = new SettingsStore(join(dir, 'data', 'settings.json'))
  const pickFolder = vi.fn<(startIn: string | null) => Promise<string | null>>()
  const create = () => new FolderService({ settings, pickFolder })
  return { dir, pickFolder, create, service: create() }
}

test('the first launch has no folder', async () => {
  const { service } = await setup()
  await expect(service.last()).resolves.toBeNull()
})

test('a chosen folder is still there after a restart', async () => {
  const { dir, pickFolder, service, create } = await setup()
  pickFolder.mockResolvedValue(join(dir, 'Фото'))
  await expect(service.choose()).resolves.toMatchObject({ ok: true, name: 'Фото' })
  await expect(create().last()).resolves.toMatchObject({ ok: true, path: join(dir, 'Фото') })
})

test('the dialog starts in the last folder', async () => {
  const { dir, pickFolder, service } = await setup()
  await service.open(join(dir, 'Відео'))
  pickFolder.mockResolvedValue(null)
  await expect(service.choose()).resolves.toBeNull()
  expect(pickFolder).toHaveBeenCalledExactlyOnceWith(join(dir, 'Відео'))
})

test('a dropped file does not replace the open folder', async () => {
  const { dir, service } = await setup()
  await service.open(join(dir, 'Фото'))
  await expect(service.open(join(dir, 'file.txt'))).resolves.toMatchObject({
    problem: 'not-a-folder',
  })
  await expect(service.last()).resolves.toMatchObject({ path: join(dir, 'Фото') })
})

test('reports the last folder when it disappeared between launches', async () => {
  const { dir, service, create } = await setup()
  await service.open(join(dir, 'Фото'))
  await rm(join(dir, 'Фото'), { recursive: true })
  await expect(create().last()).resolves.toMatchObject({ ok: false, problem: 'missing' })
})
