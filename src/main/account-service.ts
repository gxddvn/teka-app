import type { AccountState } from '../core/types'
import type { AppKeyStore } from './app-key'
import { UnreadableSecretError } from './secret-file'

export interface AccountServiceDeps {
  keys: Pick<AppKeyStore, 'read' | 'save'>
}

/** Leads the owner to a working Telegram account and says which step is next. */
export class AccountService {
  constructor(private readonly deps: AccountServiceDeps) {}

  async state(): Promise<AccountState> {
    try {
      const key = await this.deps.keys.read()
      return key === null ? { step: 'key', problem: null } : { step: 'signed-out' }
    } catch (error) {
      if (error instanceof UnreadableSecretError) return { step: 'key', problem: 'unreadable' }
      throw error
    }
  }

  async saveKey(apiId: string, apiHash: string): Promise<AccountState> {
    const problem = await this.deps.keys.save(apiId, apiHash)
    return problem === null ? { step: 'signed-out' } : { step: 'key', problem }
  }
}
