import type { AppKeyProblem } from '../core/types'
import { NoEncryptionError, type SecretFile } from './secret-file'

/** Identifies the app to Telegram. By itself it gives no access to the account. */
export interface AppKey {
  apiId: number
  apiHash: string
}

const MAX_API_ID = 2 ** 31 - 1

/** Keeps the key encrypted on disk. The window can send a key here but never gets one back. */
export class AppKeyStore {
  constructor(private readonly secret: Pick<SecretFile, 'read' | 'write' | 'remove'>) {}

  /** Null when there is no key yet. Throws `UnreadableSecretError` when it cannot be decrypted. */
  async read(): Promise<AppKey | null> {
    const saved = await this.secret.read()
    if (saved === null) return null
    const [apiId = '', apiHash = ''] = saved.split(':')
    return { apiId: Number(apiId), apiHash }
  }

  /** Takes what the owner typed. Null means that the key is saved. */
  async save(typedId: string, typedHash: string): Promise<AppKeyProblem | null> {
    const id = typedId.trim()
    const hash = typedHash.trim().toLowerCase()
    if (!/^[1-9]\d*$/.test(id) || Number(id) > MAX_API_ID) return 'bad-id'
    if (!/^[0-9a-f]{32}$/.test(hash)) return 'bad-hash'
    try {
      await this.secret.write(`${id}:${hash}`)
      return null
    } catch (error) {
      if (error instanceof NoEncryptionError) return 'no-encryption'
      throw error
    }
  }

  remove(): Promise<void> {
    return this.secret.remove()
  }
}
