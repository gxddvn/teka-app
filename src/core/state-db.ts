import { closeSync, mkdirSync, openSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

/**
 * Every item brings the file one version further. An item that has been released never changes:
 * somebody's upload waits in a file of exactly that version.
 */
export const MIGRATIONS: readonly string[] = [
  `
  -- One folder that is being sent to one group.
  create table upload (
    id integer primary key,
    root text not null,
    -- Tells the folder itself from its path, which changes when the owner renames or moves it.
    root_stamp text,
    chat_id integer not null,
    chat_title text,
    touched_at integer not null,
    unique (root, chat_id)
  ) strict;

  -- A ZIP, a folder or the loose files. It leaves this table when it leaves the root.
  create table source (
    id integer primary key,
    upload_id integer not null references upload on delete cascade,
    kind text not null check (kind in ('archive', 'folder', 'loose')),
    name text not null,
    -- Why it has stayed in the root; null until every file of it had its turn.
    outcome text,
    unique (upload_id, kind, name)
  ) strict;

  -- Keeps the title a topic got in the first plan, and the topic in the group behind it.
  create table topic (
    id integer primary key,
    source_id integer not null references source on delete cascade,
    name text not null,
    title text not null,
    chat_topic_id integer,
    unique (source_id, name)
  ) strict;

  create table file (
    id integer primary key,
    topic_id integer not null references topic on delete cascade,
    place text not null,
    size integer not null,
    modified_at real not null,
    crc32 integer,
    -- 0: not in the last plan, but Telegram has it, and that must not be forgotten.
    is_planned integer not null check (is_planned in (0, 1))
  ) strict;
  create index file_by_topic on file (topic_id);

  create table message (
    file_id integer not null references file on delete cascade,
    part text not null check (part in ('preview', 'main')),
    status text not null
      check (status in ('waiting', 'sending', 'done', 'failed', 'skipped')),
    -- 64 bits do not fit a number of JavaScript.
    random_id text not null,
    after_id integer,
    message_id integer,
    primary key (file_id, part)
  ) strict, without rowid;

  -- Messages in the groups that belong to files. They outlive the files: no other file that looks
  -- the same may ever be taken for one of these.
  create table arrived (
    chat_id integer not null,
    message_id integer not null,
    primary key (chat_id, message_id)
  ) strict, without rowid;

  -- The last caption in every topic of the group: files that come next stand under it.
  create table caption (
    upload_id integer not null references upload on delete cascade,
    chat_topic_id integer not null,
    text text not null,
    status text not null check (status in ('sending', 'done')),
    random_id text not null,
    after_id integer not null,
    primary key (upload_id, chat_topic_id)
  ) strict, without rowid;
  `,
]

/** The file was written by a newer Teka, and this one would only spoil it. */
export class NewerStateError extends Error {
  constructor(version: number) {
    super(`The state has version ${version}, which this app does not know`)
    this.name = 'NewerStateError'
  }
}

/** Opens the state of the uploads and brings it to the current version. */
export function openStateDb(file: string, migrations = MIGRATIONS): DatabaseSync {
  mkdirSync(dirname(file), { recursive: true })
  // Names of family files are nobody's business; SQLite gives its other files the same rights.
  closeSync(openSync(file, 'a', 0o600))
  return setUpStateDb(new DatabaseSync(file), migrations)
}

/** Closes the database when it cannot be used. */
export function setUpStateDb(db: DatabaseSync, migrations = MIGRATIONS): DatabaseSync {
  try {
    // A change has to be on the disk itself, not in its cache, before a message goes out.
    db.exec(`
      pragma journal_mode = wal;
      pragma synchronous = full;
      pragma fullfsync = on;
      pragma checkpoint_fullfsync = on;
      pragma foreign_keys = on;
    `)
    migrate(db, migrations)
    return db
  } catch (error) {
    db.close()
    throw error
  }
}

function migrate(db: DatabaseSync, migrations: readonly string[]): void {
  const version = Number(db.prepare('pragma user_version').get()?.['user_version'])
  if (version > migrations.length) throw new NewerStateError(version)
  for (const [index, migration] of migrations.entries()) {
    if (index < version) continue
    inTransaction(db, () => {
      db.exec(migration)
      db.exec(`pragma user_version = ${index + 1}`)
    })
  }
}

/** All of it or nothing. */
export function inTransaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec('begin immediate')
  try {
    const result = work()
    db.exec('commit')
    return result
  } catch (error) {
    // SQLite may have ended it already, for example because the disk is full.
    if (db.isTransaction) db.exec('rollback')
    throw error
  }
}
