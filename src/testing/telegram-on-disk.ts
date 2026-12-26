import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { FakeTelegram, type FakeOptions, type FakeState } from './fake-telegram'

/**
 * A made-up Telegram that outlives the app, as the real one does. Every change is in the file
 * before the app gets the answer. `isNew` says that there was nothing in the file yet.
 */
export function openTelegramOnDisk(
  file: string,
  options: FakeOptions = {},
): { telegram: FakeTelegram; isNew: boolean } {
  const telegram = new FakeTelegram({
    ...options,
    onChange: () => {
      writeFileSync(`${file}.tmp`, JSON.stringify(telegram.snapshot()))
      renameSync(`${file}.tmp`, file)
    },
  })
  const saved = readSaved(file)
  if (saved) telegram.restore(saved)
  return { telegram, isNew: saved === null }
}

function readSaved(file: string): FakeState | null {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as FakeState
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}
