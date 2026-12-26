import { DatabaseSync } from 'node:sqlite'
import { onTestFinished } from 'vitest'
import { setUpStateDb } from '../core/state-db'
import { UploadJournal } from '../core/upload-journal'

/** The state of the uploads in memory. */
export function memoryDb(): DatabaseSync {
  const db = setUpStateDb(new DatabaseSync(':memory:'))
  onTestFinished(() => db.close())
  return db
}

export function memoryJournal(): UploadJournal {
  let time = 0
  return new UploadJournal(memoryDb(), () => ++time)
}
