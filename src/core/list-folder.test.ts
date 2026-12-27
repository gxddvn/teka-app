import { symlink } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { makeTempDir, writeTree } from '../testing/temp-dir'
import { listFolder } from './list-folder'

test('tells folders and files from links, wherever they lead', async () => {
  const root = await makeTempDir()
  await writeTree(root, { 'а/б.txt': 'x', 'в.txt': 'x' })
  await symlink(join(root, 'а'), join(root, 'до папки'), 'junction')
  const items = await listFolder(root)
  expect(new Map(items.map(({ name, kind }) => [name.normalize(), kind]))).toEqual(
    new Map([
      ['а', 'folder'],
      ['в.txt', 'file'],
      ['до папки', 'other'],
    ]),
  )
})
