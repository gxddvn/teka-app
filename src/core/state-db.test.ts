import { stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { describe, expect, test } from 'vitest'
import { makeTempDir } from '../testing/temp-dir'
import { inTransaction, MIGRATIONS, NewerStateError, openStateDb } from './state-db'

const makeFile = async () => join(await makeTempDir(), 'Teka', 'state.db')
const ADD_UPLOAD = `insert into upload (root, chat_id, touched_at) values ('/Фото', -1001234567890, 1)`
const countUploads = (db: DatabaseSync) =>
  db.prepare('select count(*) as count from upload').get()?.['count']

test('keeps everything between launches, and only for this user', async () => {
  const file = await makeFile()
  const db = openStateDb(file)
  db.exec(ADD_UPLOAD)
  for (const name of [file, `${file}-wal`]) expect((await stat(name)).mode & 0o777).toBe(0o600)
  db.close()

  const again = openStateDb(file)
  expect({ ...again.prepare('select root, chat_id from upload').get() }).toEqual({
    root: '/Фото',
    chat_id: -1001234567890,
  })
  again.close()
})

test('a change is on the disk before the next step', async () => {
  const db = openStateDb(await makeFile())
  const pragma = (name: string) => Object.values(db.prepare(`pragma ${name}`).get() ?? {})[0]
  expect(pragma('journal_mode')).toBe('wal')
  expect(pragma('synchronous')).toBe(2)
  expect(pragma('fullfsync')).toBe(1)
  expect(pragma('foreign_keys')).toBe(1)
  db.close()
})

describe('a new version', () => {
  const NEXT = [
    ...MIGRATIONS,
    `alter table upload add column note text not null default 'без нотатки'`,
  ]

  test('keeps the old data', async () => {
    const file = await makeFile()
    const old = openStateDb(file)
    old.exec(ADD_UPLOAD)
    old.close()

    const db = openStateDb(file, NEXT)
    expect({ ...db.prepare('select root, note from upload').get() }).toEqual({
      root: '/Фото',
      note: 'без нотатки',
    })
    db.close()
    // Nothing is done twice.
    openStateDb(file, NEXT).close()
  })

  test('that breaks in the middle changes nothing', async () => {
    const file = await makeFile()
    const old = openStateDb(file)
    old.exec(ADD_UPLOAD)
    old.close()
    const broken = [...MIGRATIONS, 'delete from upload; alter table nothing add column x text']
    expect(() => openStateDb(file, broken)).toThrow('nothing')

    const db = openStateDb(file)
    expect(countUploads(db)).toBe(1)
    db.close()
  })

  test('is left alone by an older app', async () => {
    const file = await makeFile()
    openStateDb(file, NEXT).close()
    expect(() => openStateDb(file)).toThrow(NewerStateError)
  })
})

test('a spoiled file is not replaced silently', async () => {
  const file = join(await makeTempDir(), 'state.db')
  await writeFile(file, 'це не база'.repeat(200))
  expect(() => openStateDb(file)).toThrow('not a database')
})

test('a transaction is all or nothing', async () => {
  const db = openStateDb(await makeFile())
  expect(() =>
    inTransaction(db, () => {
      db.exec(ADD_UPLOAD)
      throw new Error('boom')
    }),
  ).toThrow('boom')
  expect(countUploads(db)).toBe(0)
  db.close()
})
