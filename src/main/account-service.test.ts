import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { fakeCipher } from '../testing/fake-cipher'
import { makeTempDir } from '../testing/temp-dir'
import { AccountService } from './account-service'
import { AppKeyStore } from './app-key'
import { SecretFile } from './secret-file'

/** Looks like a key, but Telegram never gave it to anybody. */
const API_ID = '1234567'
const API_HASH = '0123456789abcdef0123456789abcdef'

async function setup(cipher = fakeCipher()) {
  const file = join(await makeTempDir(), 'key.bin')
  const keys = new AppKeyStore(new SecretFile(file, cipher))
  const create = () => new AccountService({ keys })
  return { file, keys, create, account: create() }
}

test('the first launch asks for the key', async () => {
  const { account } = await setup()
  await expect(account.state()).resolves.toEqual({ step: 'key', problem: null })
})

test('the key is entered once and survives a restart', async () => {
  const { account, keys, create } = await setup()
  await expect(account.saveKey(` ${API_ID} `, `${API_HASH.toUpperCase()}\n`)).resolves.toEqual({
    step: 'signed-out',
  })
  await expect(create().state()).resolves.toEqual({ step: 'signed-out' })
  await expect(keys.read()).resolves.toEqual({ apiId: 1234567, apiHash: API_HASH })
})

test('neither the file nor the state shows the key', async () => {
  const { account, file } = await setup()
  const state = await account.saveKey(API_ID, API_HASH)
  const seen = `${(await readFile(file)).toString('latin1')}${JSON.stringify([state, await account.state()])}`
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
  const { account } = await setup()
  await expect(account.saveKey(id, hash)).resolves.toEqual({ step: 'key', problem })
  await expect(account.state()).resolves.toEqual({ step: 'key', problem: null })
})

test('without encryption the key is not saved, and the owner is told', async () => {
  const { account } = await setup(fakeCipher({ available: false }))
  await expect(account.saveKey(API_ID, API_HASH)).resolves.toEqual({
    step: 'key',
    problem: 'no-encryption',
  })
  await expect(account.state()).resolves.toEqual({ step: 'key', problem: null })
})

test('a key that cannot be decrypted is asked for again', async () => {
  const { account, file } = await setup()
  await writeFile(file, 'garbage')
  await expect(account.state()).resolves.toEqual({ step: 'key', problem: 'unreadable' })
  await account.saveKey(API_ID, API_HASH)
  await expect(account.state()).resolves.toEqual({ step: 'signed-out' })
})
