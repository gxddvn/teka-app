import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, test, vi } from 'vitest'
import { ConnectionLostError, SignedOutError } from '../core/telegram'
import type { AccountState } from '../core/types'
import { eventually } from '../testing/eventually'
import { FakeAccount } from '../testing/fake-account'
import { fakeCipher } from '../testing/fake-cipher'
import { memoryLog } from '../testing/memory-log'
import { makeTempDir } from '../testing/temp-dir'
import { AccountService } from './account-service'
import { AppKeyStore } from './app-key'
import { SecretFile } from './secret-file'

/** Looks like a key, but Telegram never gave it to anybody. */
const API_ID = '1234567'
const API_HASH = '0123456789abcdef0123456789abcdef'

const SIGNED_IN: AccountState = { step: 'signed-in', name: 'Оля', isPremium: false }

async function setup(cipher = fakeCipher()) {
  const dir = await makeTempDir()
  const telegram = new FakeAccount()
  const keys = new AppKeyStore(new SecretFile(join(dir, 'key.bin'), cipher))
  const states: AccountState[] = []
  /** A new launch of the app on the same disk. */
  const launch = async () => {
    const account = new AccountService({
      keys,
      session: new SecretFile(join(dir, 'session.bin'), cipher),
      connect: telegram.connect,
      onChange: (state) => states.push(state),
      log: memoryLog(),
    })
    await account.start()
    return account
  }
  const account = await launch()
  const until = (step: AccountState['step'], from = account) =>
    eventually(() => expect(from.state().step).toBe(step))
  /** Everything the disk holds, to look for secrets in it. */
  const disk = async () => {
    const files = await readdir(dir)
    return (await Promise.all(files.map((name) => readFile(join(dir, name), 'latin1')))).join('\n')
  }
  return { dir, telegram, keys, account, states, launch, until, disk }
}

/** An account that went through the whole sign-in. */
async function signedIn() {
  const context = await setup()
  await context.account.saveKey(API_ID, API_HASH)
  await context.until('qr')
  context.telegram.scanCode()
  await context.until('signed-in')
  return context
}

describe('the app key', () => {
  test('the first launch asks for it', async () => {
    const { account } = await setup()
    expect(account.state()).toEqual({ step: 'key', problem: null })
  })

  test('it is entered once and survives a restart', async () => {
    const { account, keys, launch } = await setup()
    await account.saveKey(` ${API_ID} `, `${API_HASH.toUpperCase()}\n`)
    await expect(keys.read()).resolves.toEqual({ apiId: 1234567, apiHash: API_HASH })
    expect((await launch()).state()).toEqual({ step: 'signed-out', problem: null })
  })

  test('neither the disk nor any state shows it', async () => {
    const { states, disk } = await signedIn()
    const seen = JSON.stringify(states) + (await disk())
    expect(seen).not.toContain(API_ID)
    expect(seen).not.toContain(API_HASH)
  })

  test.each([
    ['', API_HASH, 'bad-id'],
    ['12a', API_HASH, 'bad-id'],
    ['0', API_HASH, 'bad-id'],
    ['99999999999', API_HASH, 'bad-id'],
    [API_HASH, API_ID, 'bad-id'],
    [API_ID, API_HASH.slice(1), 'bad-hash'],
    [API_ID, `${API_HASH.slice(1)}z`, 'bad-hash'],
  ])('a mistyped key is not saved %#', async (id, hash, problem) => {
    const { account, dir } = await setup()
    await account.saveKey(id, hash)
    expect(account.state()).toEqual({ step: 'key', problem })
    expect(await readdir(dir)).toEqual([])
  })

  test('without encryption it is not saved, and the owner is told', async () => {
    const { account, dir } = await setup(fakeCipher({ available: false }))
    await account.saveKey(API_ID, API_HASH)
    expect(account.state()).toEqual({ step: 'key', problem: 'no-encryption' })
    expect(await readdir(dir)).toEqual([])
  })

  test('one that cannot be decrypted is asked for again', async () => {
    const { dir, launch } = await setup()
    await writeFile(join(dir, 'key.bin'), 'garbage')
    expect((await launch()).state()).toEqual({ step: 'key', problem: 'unreadable' })
  })

  test('one that Telegram refuses is asked for again', async () => {
    const { account, telegram, until } = await setup()
    telegram.refusesKey = true
    await account.saveKey(API_ID, API_HASH)
    await until('key')
    expect(account.state()).toEqual({ step: 'key', problem: 'rejected' })
    expect(telegram.openConnections).toBe(0)
  })
})

describe('the sign-in', () => {
  test('goes from the QR code to the account', async () => {
    const { account, states } = await signedIn()
    expect(account.state()).toEqual(SIGNED_IN)
    expect(states.map(({ step }) => step)).toEqual(['key', 'connecting', 'qr', 'signed-in'])
  })

  test('an expired code is replaced by itself', async () => {
    const { account, telegram, until } = await setup()
    await account.saveKey(API_ID, API_HASH)
    await until('qr')
    const first = account.state()
    telegram.renewCode()
    expect(account.state()).toMatchObject({ step: 'qr' })
    expect(account.state()).not.toEqual(first)
  })

  test('the second password is asked until it fits and is not kept', async () => {
    const { account, telegram, until, states, disk } = await setup()
    telegram.password = 'correct-horse'
    telegram.passwordHint = 'кінь'
    await account.saveKey(API_ID, API_HASH)
    await until('qr')
    telegram.scanCode()
    await until('password')
    expect(account.state()).toEqual({
      step: 'password',
      hint: 'кінь',
      wrong: false,
      checking: false,
    })
    account.sendPassword('wrong-horse')
    expect(account.state()).toMatchObject({ checking: true })
    await eventually(() => expect(account.state()).toMatchObject({ wrong: true, checking: false }))
    account.sendPassword('correct-horse')
    await until('signed-in')
    expect(JSON.stringify(states) + (await disk())).not.toContain('horse')
  })

  test.each(['qr', 'password'] as const)('it can be cancelled at "%s"', async (step) => {
    const { account, telegram, until } = await setup()
    telegram.password = 'x'
    await account.saveKey(API_ID, API_HASH)
    await until('qr')
    if (step === 'password') telegram.scanCode()
    await until(step)
    account.cancelSignIn()
    expect(account.state()).toEqual({ step: 'signed-out', problem: null })
    await eventually(() => expect(telegram.openConnections).toBe(0))
    expect(telegram.devices.size).toBe(0)
    // And started again.
    void account.signIn()
    await until('qr')
  })

  test('without the network it says so and can be repeated', async () => {
    const { account, telegram, until } = await setup()
    telegram.isOnline = false
    await account.saveKey(API_ID, API_HASH)
    await until('signed-out')
    expect(account.state()).toEqual({ step: 'signed-out', problem: 'failed' })
    telegram.isOnline = true
    void account.signIn()
    await until('qr')
  })

  test('a session that cannot be saved is ended, not left in the list of devices', async () => {
    const cipher = fakeCipher()
    const { account, telegram, until } = await setup(cipher)
    await account.saveKey(API_ID, API_HASH)
    await until('qr')
    vi.spyOn(cipher, 'isAvailable').mockResolvedValue(false)
    telegram.scanCode()
    await until('signed-out')
    await eventually(() => expect(telegram.openConnections).toBe(0))
    expect(telegram.devices.size).toBe(0)
  })
})

describe('the session', () => {
  test('after a restart the account is still there', async () => {
    const { launch, telegram } = await signedIn()
    expect((await launch()).state()).toEqual(SIGNED_IN)
    expect(telegram.codes).toHaveLength(1)
  })

  test('is encrypted on disk and never shown to the window', async () => {
    const { telegram, states, disk } = await signedIn()
    const [session = ''] = telegram.devices
    expect(session).not.toBe('')
    expect(JSON.stringify(states) + (await disk())).not.toContain(session)
  })

  test('a sign-out removes it from the disk and from the list of devices', async () => {
    const { account, telegram, dir, launch } = await signedIn()
    await expect(account.signOut()).resolves.toBe(true)
    expect(account.state()).toEqual({ step: 'signed-out', problem: null })
    expect(telegram.devices.size).toBe(0)
    expect(await readdir(dir)).toEqual(['key.bin'])
    expect((await launch()).state()).toEqual({ step: 'signed-out', problem: null })
  })

  test('a sign-out without the network keeps the account and says so', async () => {
    const { account, telegram, dir } = await signedIn()
    telegram.isOnline = false
    await expect(account.signOut()).resolves.toBe(false)
    expect(account.state()).toEqual(SIGNED_IN)
    expect(await readdir(dir)).toContain('session.bin')
  })

  test('one that was ended from the phone is forgotten here too', async () => {
    const { telegram, dir, launch } = await signedIn()
    telegram.endSessions()
    expect((await launch()).state()).toEqual({ step: 'signed-out', problem: 'ended' })
    expect(await readdir(dir)).toEqual(['key.bin'])
  })

  test('is forgotten when any request finds out that it has ended', async () => {
    const { account, telegram, launch } = await signedIn()
    telegram.telegram.failNext('listChats', new SignedOutError())
    await expect(account.use((chats) => chats.listChats())).rejects.toThrow(SignedOutError)
    expect(account.state()).toEqual({ step: 'signed-out', problem: 'ended' })
    expect((await launch()).state()).toEqual({ step: 'signed-out', problem: null })
    await expect(account.use((chats) => chats.listChats())).rejects.toThrow(SignedOutError)
  })

  test('stays when a request fails for another reason', async () => {
    const { account, telegram } = await signedIn()
    telegram.telegram.failNext('listChats', new ConnectionLostError())
    await expect(account.use((chats) => chats.listChats())).rejects.toThrow(ConnectionLostError)
    expect(account.state()).toEqual(SIGNED_IN)
  })

  test('a failed launch keeps it, and the next try uses it', async () => {
    const { telegram, launch, until } = await signedIn()
    telegram.isOnline = false
    const account = await launch()
    expect(account.state()).toEqual({ step: 'signed-out', problem: 'failed' })
    telegram.isOnline = true
    void account.signIn()
    await until('signed-in', account)
    expect(telegram.codes).toHaveLength(1)
  })

  test('a damaged one leads to a new sign-in', async () => {
    const { dir, launch, until } = await signedIn()
    await writeFile(join(dir, 'session.bin'), await fakeCipher().encrypt('nonsense'))
    const account = await launch()
    expect(account.state()).toEqual({ step: 'signed-out', problem: 'ended' })
    void account.signIn()
    await until('qr', account)
  })
})
