import { readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test, vi } from 'vitest'
import { PRIVATE_FILE } from '../testing/access'
import { fakeCipher } from '../testing/fake-cipher'
import { makeTempDir } from '../testing/temp-dir'
import { NoEncryptionError, SecretFile, UnreadableSecretError } from './secret-file'

const SECRET = 'very-secret-text'

async function setup(cipher = fakeCipher()) {
  const dir = await makeTempDir()
  const file = join(dir, 'secret.bin')
  return { dir, file, cipher, secret: new SecretFile(file, cipher) }
}

test('a saved secret is read back after a restart', async () => {
  const { file, cipher, secret } = await setup()
  await secret.write(SECRET)
  await expect(new SecretFile(file, cipher).read()).resolves.toBe(SECRET)
})

test('the disk never sees the open text, and the file belongs to this user only', async () => {
  const { dir, file, secret } = await setup()
  await secret.write(SECRET)
  expect(await readdir(dir)).toEqual(['secret.bin'])
  expect((await readFile(file)).includes(SECRET)).toBe(false)
  expect((await stat(file)).mode & 0o777).toBe(PRIVATE_FILE)
})

test('nothing is written without encryption', async () => {
  const { dir, secret } = await setup(fakeCipher({ available: false }))
  await expect(secret.write(SECRET)).rejects.toThrow(NoEncryptionError)
  expect(await readdir(dir)).toEqual([])
})

test('a refusal to encrypt writes nothing and does not repeat the secret', async () => {
  const cipher = { ...fakeCipher(), encrypt: () => Promise.reject(new Error(SECRET)) }
  const { dir, secret } = await setup(cipher)
  const error: unknown = await secret.write(SECRET).catch((reason: unknown) => reason)
  expect(error).toBeInstanceOf(NoEncryptionError)
  expect(String(error)).not.toContain(SECRET)
  expect(await readdir(dir)).toEqual([])
})

test('no file means no secret', async () => {
  const { secret } = await setup()
  await expect(secret.read()).resolves.toBeNull()
})

test('a file from another Mac or a damaged one is not a secret', async () => {
  const { file, secret } = await setup()
  await writeFile(file, 'garbage')
  await expect(secret.read()).rejects.toThrow(UnreadableSecretError)
})

test('an outdated file is encrypted again', async () => {
  const cipher = fakeCipher({ outdated: true })
  const encrypt = vi.spyOn(cipher, 'encrypt')
  const { secret } = await setup(cipher)
  await secret.write(SECRET)
  await expect(secret.read()).resolves.toBe(SECRET)
  expect(encrypt).toHaveBeenCalledTimes(2)
})

test('removal leaves nothing on disk', async () => {
  const { dir, file, secret } = await setup()
  await secret.write(SECRET)
  await writeFile(`${file}.tmp`, 'left by a crash')
  await secret.remove()
  expect(await readdir(dir)).toEqual([])
  await expect(secret.remove()).resolves.toBeUndefined()
})
