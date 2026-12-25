import { readFile, rm } from 'node:fs/promises'
import { writePrivateFile } from './write-file'

/** The system encryption; in the app this is `safeStorage`, whose key lives in the Keychain. */
export interface Cipher {
  isAvailable: () => Promise<boolean>
  encrypt: (text: string) => Promise<Buffer>
  decrypt: (data: Buffer) => Promise<{ text: string; isOutdated: boolean }>
}

/** The system cannot encrypt now, so the secret was not written anywhere. */
export class NoEncryptionError extends Error {
  constructor() {
    super('The system encryption is not available')
    this.name = 'NoEncryptionError'
  }
}

/** The file is there, but this Mac cannot open it: the Keychain was reset or the file is damaged. */
export class UnreadableSecretError extends Error {
  constructor() {
    super('A saved secret cannot be decrypted')
    this.name = 'UnreadableSecretError'
  }
}

/** One secret on disk, always encrypted. Errors never carry the secret or its bytes. */
export class SecretFile {
  constructor(
    private readonly file: string,
    private readonly cipher: Cipher,
  ) {}

  /** Null when nothing is saved. */
  async read(): Promise<string | null> {
    let data: Buffer
    try {
      data = await readFile(this.file)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw new UnreadableSecretError()
    }
    let text: string
    let isOutdated: boolean
    try {
      ;({ text, isOutdated } = await this.cipher.decrypt(data))
    } catch {
      throw new UnreadableSecretError()
    }
    // The system changed its key; the old file still opens, so a failure here is not a problem.
    if (isOutdated) await this.write(text).catch(() => undefined)
    return text
  }

  async write(secret: string): Promise<void> {
    if (!(await this.cipher.isAvailable())) throw new NoEncryptionError()
    let data: Buffer
    try {
      data = await this.cipher.encrypt(secret)
    } catch {
      throw new NoEncryptionError()
    }
    await writePrivateFile(this.file, data)
  }

  async remove(): Promise<void> {
    await rm(this.file, { force: true })
    await rm(`${this.file}.tmp`, { force: true })
  }
}
