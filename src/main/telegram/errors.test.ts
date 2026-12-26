import { MtArgumentError, tl } from '@mtcute/node'
import { expect, test } from 'vitest'
import {
  ConnectionLostError,
  DuplicateMessageError,
  FloodWaitError,
  SignedOutError,
  TelegramRefusal,
} from '../../core/telegram'
import { toTelegramError, translated } from './errors'

const rpc = (errorCode: number, errorMessage: string) =>
  tl.RpcError.fromTl({ errorCode, errorMessage })

test.each([
  ['FLOOD_WAIT_17', 17],
  ['FLOOD_PREMIUM_WAIT_3', 3],
  ['SLOWMODE_WAIT_5', 5],
  // No number to wait for: still a pause, never a busy loop.
  ['FLOOD_WAIT_0', 1],
])('%s asks to wait %i s', (message, seconds) => {
  const error = toTelegramError(rpc(420, message))
  expect(error).toBeInstanceOf(FloodWaitError)
  expect(error).toMatchObject({ seconds })
})

test.each([
  [401, 'AUTH_KEY_UNREGISTERED'],
  [401, 'SESSION_REVOKED'],
  [401, 'USER_DEACTIVATED'],
  [406, 'AUTH_KEY_DUPLICATED'],
])('%i %s means that the session has ended', (code, message) => {
  expect(toTelegramError(rpc(code, message))).toBeInstanceOf(SignedOutError)
})

test('a repeated message is told apart from other refusals', () => {
  expect(toTelegramError(rpc(400, 'RANDOM_ID_DUPLICATE'))).toBeInstanceOf(DuplicateMessageError)
  const refusal = toTelegramError(rpc(400, 'TOPIC_CLOSED'))
  expect(refusal).toBeInstanceOf(TelegramRefusal)
  expect(refusal).toMatchObject({ code: 'TOPIC_CLOSED' })
})

test.each([
  [500, 'INTERNAL'],
  [500, 'WORKER_BUSY_TOO_LONG_RETRY'],
  [-503, 'Timeout'],
])('trouble on the server %i %s is worth another try', (code, message) => {
  expect(toTelegramError(rpc(code, message))).toBeInstanceOf(ConnectionLostError)
})

test('a repeated message is known even when the server calls it its own mistake', () => {
  expect(toTelegramError(rpc(500, 'RANDOM_ID_DUPLICATE'))).toBeInstanceOf(DuplicateMessageError)
})

test('a frozen account is a refusal, not a pause without an end', () => {
  expect(toTelegramError(rpc(420, 'FROZEN_METHOD_INVALID'))).toBeInstanceOf(TelegramRefusal)
})

test('anything unknown means that the answer was lost', () => {
  expect(toTelegramError(new Error('socket hang up'))).toBeInstanceOf(ConnectionLostError)
})

test('our own mistakes and cancellations are passed on as they are', async () => {
  const mistake = new MtArgumentError('File is too large')
  expect(toTelegramError(mistake)).toBe(mistake)
  const reason = new Error('stop')
  const signal = AbortSignal.abort(reason)
  await expect(translated(() => Promise.reject(rpc(500, 'x')), signal)).rejects.toBe(reason)
})
