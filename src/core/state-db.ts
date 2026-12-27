import { closeSync, fsyncSync, mkdirSync, openSync, renameSync, rmSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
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

  // TEKA-040 and TEKA-041. Only adds: a file of the first version keeps every row as it was.
  `
  -- The content that the message carries; null when it was sent by the first version.
  alter table message add column sha256 text;

  -- 1: the owner wants the file in Telegram once more, though it is there already.
  alter table file add column is_again integer not null default 0 check (is_again in (0, 1));

  -- A file over the limit of Telegram goes in pieces, one message each. Number 0 is the note that
  -- stands over them. The main row of such a file in the table above is «done» after the last one.
  create table piece (
    file_id integer not null references file on delete cascade,
    number integer not null,
    size integer not null,
    status text not null check (status in ('waiting', 'sending', 'done', 'failed')),
    random_id text not null,
    after_id integer,
    message_id integer,
    sha256 text,
    primary key (file_id, number)
  ) strict, without rowid;

  -- What is in the groups, whatever became of the folder it came from. Another copy of the folder
  -- is known by it.
  create table delivered (
    id integer primary key,
    chat_id integer not null,
    chat_topic_id integer not null,
    -- Folders under the topic and the name, as the owner sees them there.
    path text not null,
    size integer not null
  ) strict;
  create index delivered_by_path on delivered (chat_id, path, size);

  -- The messages with the content; more than one only for a file that went in pieces.
  create table delivered_part (
    delivered_id integer not null references delivered on delete cascade,
    number integer not null,
    size integer not null,
    sha256 text not null,
    message_id integer not null,
    primary key (delivered_id, number)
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
  return setUpStateDb(new DatabaseSync(file), migrations, (db, version) => {
    const name = basename(file, '.db')
    keepCopy(db, join(dirname(file), `${name}.v${String(version)}.db`))
  })
}

/**
 * Closes the database when it cannot be used. `beforeChange` is called with the old version before
 * the first migration of a file that already holds something.
 */
export function setUpStateDb(
  db: DatabaseSync,
  migrations = MIGRATIONS,
  beforeChange?: (db: DatabaseSync, version: number) => void,
): DatabaseSync {
  try {
    // A change has to be on the disk itself, not in its cache, before a message goes out.
    db.exec(`
      pragma journal_mode = wal;
      pragma synchronous = full;
      pragma fullfsync = on;
      pragma checkpoint_fullfsync = on;
      pragma foreign_keys = on;
    `)
    migrate(db, migrations, beforeChange)
    return db
  } catch (error) {
    db.close()
    throw error
  }
}

/**
 * A whole copy of the state next to it, for an owner who goes back to an earlier Teka: that one does
 * not open a newer file. Without the copy nothing is changed.
 */
function keepCopy(db: DatabaseSync, copy: string): void {
  const draft = `${copy}.tmp`
  rmSync(draft, { force: true })
  const handle = openSync(draft, 'a', 0o600)
  try {
    // Takes what is still in the journal of the database too.
    db.prepare('vacuum into ?').run(draft)
    fsyncSync(handle)
  } finally {
    closeSync(handle)
  }
  renameSync(draft, copy)
}

function migrate(
  db: DatabaseSync,
  migrations: readonly string[],
  beforeChange?: (db: DatabaseSync, version: number) => void,
): void {
  const version = Number(db.prepare('pragma user_version').get()?.['user_version'])
  if (version > migrations.length) throw new NewerStateError(version)
  if (version > 0 && version < migrations.length) beforeChange?.(db, version)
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
