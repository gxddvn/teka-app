import { FloodWaitError, SignedOutError, TelegramRefusal } from '../core/telegram'
import type { AccountState, SignInProblem } from '../core/types'
import type { AppKey, AppKeyStore } from './app-key'
import type { Log } from './log-file'
import { UnreadableSecretError, type SecretFile } from './secret-file'
import type { Connect, TelegramConnection } from './telegram/connection'
import { qrCode } from './telegram/qr-code'

export interface AccountServiceDeps {
  keys: Pick<AppKeyStore, 'read' | 'save'>
  session: Pick<SecretFile, 'read' | 'write' | 'remove'>
  connect: Connect
  /** Called on every change, so the window never has to ask twice. */
  onChange: (state: AccountState) => void
  log: Pick<Log, 'problem'>
}

/** How long to wait for Telegram to confirm that the session has ended. */
const SIGN_OUT_TIMEOUT_MS = 15_000

/** Errors after which only another app key helps. */
const KEY_REFUSALS = new Set(['API_ID_INVALID', 'API_ID_PUBLISHED_FLOOD'])

interface Attempt {
  controller: AbortController
  /** Set while the second password is awaited. */
  password: PromiseWithResolvers<string> | null
}

/**
 * Leads the owner to a working Telegram account and says which step is next.
 * The session lives in memory and in the encrypted file; the window never sees it.
 */
export class AccountService {
  private current: AccountState = { step: 'connecting', signingIn: false }
  private connection: TelegramConnection | null = null
  private attempt: Attempt | null = null

  constructor(private readonly deps: AccountServiceDeps) {}

  state(): AccountState {
    return this.current
  }

  /** Returns to the account of the previous launch. */
  async start(): Promise<void> {
    try {
      const key = await this.readKey()
      if (!key) return
      const session = await this.readSession()
      if (session === null) this.set({ step: 'signed-out', problem: null })
      else await this.resume(key, session)
    } catch (error) {
      this.fail(error)
    }
  }

  async saveKey(apiId: string, apiHash: string): Promise<void> {
    const problem = await this.deps.keys.save(apiId, apiHash)
    // The QR code may be on screen for minutes; saving is done already.
    if (problem === null) void this.signIn()
    else this.set({ step: 'key', problem })
  }

  /** The old key stays on disk until a new one is saved. */
  changeKey(): void {
    if (this.current.step === 'signed-in') return
    this.cancelSignIn()
    this.set({ step: 'key', problem: null })
  }

  /** Shows a QR code and waits for the phone. A session that is still saved is tried first. */
  async signIn(): Promise<void> {
    if (this.attempt || this.connection) return
    const attempt: Attempt = { controller: new AbortController(), password: null }
    this.attempt = attempt
    this.set({ step: 'connecting', signingIn: true })
    try {
      const key = await this.readKey()
      if (!key) return
      const session = await this.readSession()
      if (session !== null) {
        if ((await this.resume(key, session)) !== 'ended') return
        this.set({ step: 'connecting', signingIn: true })
      }
      await this.signInWithQr(key, attempt)
    } catch (error) {
      if (!attempt.controller.signal.aborted) this.fail(error)
    } finally {
      if (this.attempt === attempt) this.attempt = null
    }
  }

  cancelSignIn(): void {
    if (!this.attempt) return
    const { controller, password } = this.attempt
    this.attempt = null
    const reason = new DOMException('The owner cancelled the sign-in', 'AbortError')
    controller.abort(reason)
    password?.reject(reason)
    this.set({ step: 'signed-out', problem: null })
  }

  /** Goes straight to Telegram and is not kept anywhere. */
  sendPassword(text: string): void {
    if (this.current.step !== 'password' || !this.attempt?.password) return
    this.set({ ...this.current, wrong: false, checking: true })
    this.attempt.password.resolve(text)
  }

  /** False when Telegram did not confirm: then the session is still alive and stays here too. */
  async signOut(): Promise<boolean> {
    if (!this.connection) return true
    try {
      await this.connection.signOut(AbortSignal.timeout(SIGN_OUT_TIMEOUT_MS))
    } catch (error) {
      if (!(error instanceof SignedOutError)) {
        this.deps.log.problem('Telegram has not confirmed the sign-out', error)
        return false
      }
    }
    await this.forgetSession(null)
    return true
  }

  /** Gives the account to `work`. When Telegram says that the session is over, forgets it. */
  async use<T>(work: (telegram: TelegramConnection['telegram']) => Promise<T>): Promise<T> {
    const { connection } = this
    if (!connection) throw new SignedOutError()
    try {
      return await work(connection.telegram)
    } catch (error) {
      if (error instanceof SignedOutError && this.connection === connection) {
        await this.sessionEnded()
      }
      throw error
    }
  }

  /** The session was ended from another device or by Telegram itself. */
  private async sessionEnded(): Promise<void> {
    await this.forgetSession('ended')
  }

  private async signInWithQr(key: AppKey, attempt: Attempt): Promise<void> {
    const { signal } = attempt.controller
    const connection = await this.deps.connect(key, null)
    let isSignedIn = false
    let isSaved = false
    try {
      await connection.signInWithQr({
        onCode: (link) => {
          if (!signal.aborted) this.set({ step: 'qr', code: qrCode(link) })
        },
        askPassword: (hint, wrong) => {
          signal.throwIfAborted()
          attempt.password = Promise.withResolvers<string>()
          this.set({ step: 'password', hint, wrong, checking: false })
          return attempt.password.promise
        },
        signal,
      })
      isSignedIn = true
      signal.throwIfAborted()
      const account = await connection.account()
      await this.deps.session.write(await connection.exportSession())
      isSaved = true
      this.connection = connection
      this.set({ step: 'signed-in', ...account })
    } finally {
      if (!isSaved) void abandon(connection, isSignedIn)
    }
  }

  private async resume(key: AppKey, session: string): Promise<'signed-in' | 'ended' | 'failed'> {
    this.set({ step: 'connecting', signingIn: false })
    try {
      // This does not touch the network yet, so it fails only when the session itself is broken.
      this.connection = await this.deps.connect(key, session)
    } catch (error) {
      this.deps.log.problem('The saved session does not fit', error)
      await this.sessionEnded()
      return 'ended'
    }
    try {
      this.set({ step: 'signed-in', ...(await this.connection.account()) })
      return 'signed-in'
    } catch (error) {
      if (error instanceof SignedOutError) {
        await this.sessionEnded()
        return 'ended'
      }
      void this.connection.close()
      this.connection = null
      this.fail(error)
      return 'failed'
    }
  }

  private async forgetSession(problem: SignInProblem | null): Promise<void> {
    const { connection } = this
    this.connection = null
    await this.deps.session.remove()
    this.set({ step: 'signed-out', problem })
    void connection?.close()
  }

  private fail(error: unknown): void {
    this.deps.log.problem('There is no way into the account', error)
    if (error instanceof TelegramRefusal && KEY_REFUSALS.has(error.code)) {
      this.set({ step: 'key', problem: 'rejected' })
    } else {
      const problem = error instanceof FloodWaitError ? 'too-many' : 'failed'
      this.set({ step: 'signed-out', problem })
    }
  }

  /** Without a key there is nothing to do, so the state already asks for one. */
  private async readKey(): Promise<AppKey | null> {
    try {
      const key = await this.deps.keys.read()
      if (key === null) this.set({ step: 'key', problem: null })
      return key
    } catch (error) {
      if (!(error instanceof UnreadableSecretError)) throw error
      this.set({ step: 'key', problem: 'unreadable' })
      return null
    }
  }

  private async readSession(): Promise<string | null> {
    try {
      return await this.deps.session.read()
    } catch (error) {
      // A session that cannot be decrypted is as good as none: the owner signs in again.
      if (error instanceof UnreadableSecretError) return null
      throw error
    }
  }

  private set(state: AccountState): void {
    this.current = state
    this.deps.onChange(state)
  }
}

/** Closes a sign-in that did not finish, so it does not stay in the list of devices. */
async function abandon(connection: TelegramConnection, isSignedIn: boolean): Promise<void> {
  try {
    if (isSignedIn) await connection.signOut(AbortSignal.timeout(SIGN_OUT_TIMEOUT_MS))
  } catch {
    // Nothing more can be done from here; the owner can end the session from the phone.
  } finally {
    await connection.close()
  }
}
