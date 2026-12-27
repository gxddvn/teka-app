import { readFile } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import { tl } from '@mtcute/node'
import { expect, test } from 'vitest'
import { FileProblemError } from '../core/local-files'
import { ConnectionLostError, TelegramRefusal } from '../core/telegram'
import { describeError, stackOf } from './safe-error'

const caught = async (act: () => unknown): Promise<unknown> => {
  try {
    await act()
  } catch (error) {
    return error
  }
  throw new Error('It has not failed')
}

test('names what the system says, without the file', async () => {
  const error = await caught(() => readFile('/Users/me/Паспорт.pdf'))
  expect((error as Error).message).toContain('Паспорт')
  expect(describeError(error)).toBe('Error ENOENT open')
  expect(describeError(new FileProblemError('missing', { cause: error }))).toBe(
    'FileProblemError ← Error ENOENT open',
  )
})

test('names what Telegram and SQLite say', async () => {
  expect(describeError(new TelegramRefusal('CHAT_WRITE_FORBIDDEN'))).toBe(
    'TelegramRefusal CHAT_WRITE_FORBIDDEN',
  )
  const rpc = new tl.RpcError(500, 'WORKER_BUSY_TOO_LONG_RETRY')
  expect(describeError(new ConnectionLostError({ cause: rpc }))).toMatch(
    /^ConnectionLostError ← \w+ 500 WORKER_BUSY_TOO_LONG_RETRY$/,
  )
  const sql = await caught(() => new DatabaseSync(':memory:').exec('SELECT secret FROM family'))
  expect(describeError(sql)).toBe('Error ERR_SQLITE_ERROR 1')
})

test('nothing that only looks like a code gets through', () => {
  const odd = Object.assign(new Error('x'), {
    name: 'Паспорт Олі',
    code: '0123456789abcdef0123456789abcdef',
    text: '+380501234567',
    errcode: 380501234567,
    syscall: '/Users/me',
  })
  expect(describeError(odd)).toBe('an object')
  expect(describeError(Object.assign(new Error('x'), { code: 380501234567 }))).toBe('Error')
  for (const thrown of ['пароль', 380501234567, null, undefined, { secret: 'пароль' }]) {
    expect(describeError(thrown)).not.toMatch(/пароль|380/)
    expect(stackOf(thrown)).toEqual([])
  }
})

test('a chain that goes in a circle has an end', () => {
  const error = new Error('x')
  error.cause = error
  expect(describeError(error)).toBe('Error ← Error ← Error ← Error')
})

test('the stack has places in the code only', () => {
  const message = 'Пароль 1234\n    at secret (/Users/me/Паспорт.pdf:1:1)'
  const frames = stackOf(new Error(message))
  expect(frames[0]).toMatch(/^at .+ \(safe-error\.test\.ts:\d+:\d+\)$/)
  expect(frames.join('\n')).not.toMatch(/Паспорт|Users|1234/)
  expect(frames.length).toBeLessThanOrEqual(8)
})
