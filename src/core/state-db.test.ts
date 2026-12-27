import { copyFile, mkdir, readdir, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { describe, expect, test } from 'vitest'
import { PRIVATE_FILE } from '../testing/access'
import { makeTempDir } from '../testing/temp-dir'
import { inTransaction, MIGRATIONS, NewerStateError, openStateDb } from './state-db'
import { UploadJournal } from './upload-journal'

const makeFile = async () => join(await makeTempDir(), 'Teka', 'state.db')
const ADD_UPLOAD = `insert into upload (root, chat_id, touched_at) values ('/Фото', -1001234567890, 1)`
const countUploads = (db: DatabaseSync) =>
  db.prepare('select count(*) as count from upload').get()?.['count']

test('keeps everything between launches, and only for this user', async () => {
  const file = await makeFile()
  const db = openStateDb(file)
  db.exec(ADD_UPLOAD)
  for (const name of [file, `${file}-wal`]) {
    expect((await stat(name)).mode & 0o777).toBe(PRIVATE_FILE)
  }
  new UploadJournal(db).close()
  // The owner may put another copy in its place, and nothing of this one would get into it.
  await expect(readdir(dirname(file))).resolves.toEqual([basename(file)])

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

describe('a state that the first version has left', () => {
  /** A folder in the middle of its way, exactly as the released app has written it. */
  async function makeOldState() {
    const file = await makeFile()
    const db = openStateDb(file, MIGRATIONS.slice(0, 1))
    db.exec(`
      insert into upload values (1, '/Архів', '7:1', -100, 'Сімʼя', 5);
      insert into source values (2, 1, 'folder', 'Фото', null);
      insert into topic values (3, 2, 'Фото', 'Фото', 55);
      insert into file values (4, 3, 'a.jpg', 10, 1.5, null, 1), (5, 3, 'b.txt', 20, 2.5, 7, 0);
      insert into message values (4, 'preview', 'done', '-9', 60, 61),
        (4, 'main', 'sending', '9223372036854775807', 61, null),
        (5, 'main', 'done', '8', 62, 63);
      insert into arrived values (-100, 61), (-100, 63);
      insert into caption values (1, 55, '📁 2020', 'done', '4', 59);
    `)
    return { file, db }
  }
  const TABLES = ['upload', 'source', 'topic', 'file', 'message', 'arrived', 'caption']
  const rowsOf = (db: DatabaseSync) =>
    Object.fromEntries(
      TABLES.map((table) => [
        table,
        db
          .prepare(`select * from ${table}`)
          .all()
          .map((row) => {
            const { sha256, is_again, ...old } = row
            expect(sha256 ?? null).toBeNull()
            expect(is_again ?? 0).toBe(0)
            return old
          }),
      ]),
    )

  test('keeps every row, and a copy of it stays next to the new one', async () => {
    const { file, db: old } = await makeOldState()
    const before = rowsOf(old)
    // The app was killed: everything is still in the journal of the database.
    const crashed = join(dirname(file), 'crashed', 'state.db')
    await mkdir(dirname(crashed))
    for (const end of ['', '-wal']) await copyFile(`${file}${end}`, `${crashed}${end}`)
    old.close()

    const db = openStateDb(crashed)
    expect(rowsOf(db)).toEqual(before)
    expect(db.prepare('pragma foreign_key_check').all()).toEqual([])
    db.close()

    const copy = join(dirname(crashed), 'state.v1.db')
    expect((await stat(copy)).mode & 0o777).toBe(PRIVATE_FILE)
    // The app of that version opens the copy.
    const back = openStateDb(copy, MIGRATIONS.slice(0, 1))
    expect(rowsOf(back)).toEqual(before)
    back.close()
  })

  test('is copied only once, and a new state not at all', async () => {
    const { file, db } = await makeOldState()
    db.close()
    openStateDb(file).close()
    const { mtimeMs } = await stat(join(dirname(file), 'state.v1.db'))
    openStateDb(file).close()
    expect((await stat(join(dirname(file), 'state.v1.db'))).mtimeMs).toBe(mtimeMs)

    const fresh = await makeFile()
    openStateDb(fresh).close()
    expect(await readdir(dirname(fresh))).toEqual(['state.db'])
  })

  test('stays as it was when there is no place for the copy', async () => {
    const { file, db } = await makeOldState()
    const before = rowsOf(db)
    db.close()
    // Something that cannot be replaced stands in the way.
    await mkdir(join(dirname(file), 'state.v1.db', 'x'), { recursive: true })
    expect(() => openStateDb(file)).toThrow()
    const again = openStateDb(file, MIGRATIONS.slice(0, 1))
    expect(rowsOf(again)).toEqual(before)
    again.close()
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
