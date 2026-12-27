import type { tl } from '@mtcute/node'
import { describe, expect, test, vi } from 'vitest'
import { SignedOutError } from '../../core/telegram'
import { rpcError, stubClient } from '../../testing/stub-client'
import { connectToTelegram, MtcuteConnection } from './mtcute-connection'
import { qrCode } from './qr-code'

function setup() {
  const stub = stubClient()
  return { ...stub, connection: new MtcuteConnection(stub.client) }
}

const me: tl.RawUser = { _: 'user', id: 1, firstName: 'Оля', lastName: 'Коваль', premium: true }

const token = (): tl.auth.RawLoginToken => ({
  _: 'auth.loginToken',
  expires: Math.round(Date.now() / 1000) + 30,
  token: Uint8Array.from([1, 2, 3]),
})

test('tells whose account it is', async () => {
  const { respondWith, connection } = setup()
  respondWith('users.getUsers', () => [me])
  await expect(connection.account()).resolves.toEqual({ name: 'Оля Коваль', isPremium: true })
})

test('finds out that the session has ended', async () => {
  const { respondWith, connection } = setup()
  respondWith('users.getUsers', () => {
    throw rpcError(401, 'SESSION_REVOKED')
  })
  await expect(connection.account()).rejects.toThrow(SignedOutError)
})

test('a sign-out ends the session on the server', async () => {
  const { respondWith, requests, connection } = setup()
  respondWith('auth.logOut', () => ({ _: 'auth.loggedOut' }))
  await connection.signOut(new AbortController().signal)
  expect(requests).toEqual([{ _: 'auth.logOut' }])
})

test('shows a link for the QR code and signs in after the scan', async () => {
  const { server, respondWith, connection } = setup()
  let isScanned = false
  respondWith('auth.exportLoginToken', () =>
    isScanned
      ? {
          _: 'auth.loginTokenSuccess',
          authorization: { _: 'auth.authorization', user: me },
        }
      : token(),
  )
  respondWith('users.getUsers', () => [me])
  const onCode = vi.fn(() => {
    isScanned = true
    // The server tells that the phone has confirmed the code.
    setTimeout(() => {
      server.onServerUpdate.emit({
        _: 'updateShort',
        update: { _: 'updateLoginToken' },
        date: 0,
      })
    })
  })
  await connection.signInWithQr({
    onCode,
    askPassword: () => Promise.reject(new Error('Not expected in this test')),
    signal: new AbortController().signal,
  })
  expect(onCode).toHaveBeenCalledExactlyOnceWith('tg://login?token=AQID')
})

test('a cancelled sign-in stops waiting', async () => {
  const { respondWith, connection } = setup()
  respondWith('auth.exportLoginToken', token)
  const controller = new AbortController()
  const signIn = connection.signInWithQr({
    onCode: () => setTimeout(() => controller.abort(new Error('stop'))),
    askPassword: () => Promise.reject(new Error('Not expected in this test')),
    signal: controller.signal,
  })
  await expect(signIn).rejects.toThrow('stop')
})

test('asks for the second password, even when there is no hint', async () => {
  const { respondWith, connection } = setup()
  respondWith('auth.exportLoginToken', () => {
    throw rpcError(401, 'SESSION_PASSWORD_NEEDED')
  })
  respondWith('account.getPassword', () => {
    throw rpcError(500, 'NOT_NOW')
  })
  const askPassword = vi.fn(() => Promise.reject(new Error('cancelled')))
  const signal = new AbortController().signal
  await expect(connection.signInWithQr({ onCode: vi.fn(), askPassword, signal })).rejects.toThrow()
  // The hint is only a help: without it the password is asked all the same.
  expect(askPassword).toHaveBeenCalledExactlyOnceWith(null, false)
})

describe('the saved session', () => {
  const key = { apiId: 1, apiHash: 'x' }
  const info = { appVersion: '1.0.0', deviceModel: 'Mac', systemVersion: 'macOS 26' }

  test('a broken one is refused before any request', async () => {
    await expect(connectToTelegram(key, 'nonsense', info)).rejects.toThrow()
  })

  test('one goes in and the same one comes out', async () => {
    const { client, server } = stubClient()
    await server.mt.storage.provider.authKeys.set(2, new Uint8Array(256).fill(7))
    const session = await client.exportSession()
    const connection = await connectToTelegram(key, session, info)
    await expect(connection.exportSession()).resolves.toBe(session)
    await connection.close()
  })
})

test('the QR code has an empty frame and fits its grid', () => {
  const { size, path } = qrCode('tg://login?token=AQID')
  const cells = [...path.matchAll(/M(\d+) (\d+)h1v1h-1z/g)].map(([, x, y]) => [
    Number(x),
    Number(y),
  ])
  expect(cells.length).toBeGreaterThan(100)
  for (const cell of cells.flat()) {
    expect(cell).toBeGreaterThanOrEqual(4)
    expect(cell).toBeLessThan(size - 4)
  }
})
