import { ConnectionLostError, SignedOutError, TelegramRefusal } from '../core/telegram'
import type { Connect, QrSignIn, TelegramConnection } from '../main/telegram/connection'
import { FakeTelegram } from './fake-telegram'

const SESSION_PREFIX = 'fake-session-'

/**
 * The sign-in side of Telegram in memory: QR codes, the second password and the list of devices.
 * The test plays the phone.
 */
export class FakeAccount {
  /** Sessions that the server considers alive, as in Settings → Devices. */
  readonly devices = new Set<string>()
  /** Every link that was shown as a QR code. */
  readonly codes: string[] = []
  password: string | null = null
  passwordHint: string | null = null
  name = 'Оля'
  isPremium = false
  isOnline = true
  /** Refuses the app key, as the server does with a wrong one. */
  refusesKey = false
  openConnections = 0

  constructor(readonly telegram = new FakeTelegram()) {}

  private waiting: { options: QrSignIn; done: PromiseWithResolvers<void> } | null = null
  private nextSession = 1

  readonly connect: Connect = (_key, saved) => {
    if (saved !== null && !saved.startsWith(SESSION_PREFIX)) {
      return Promise.reject(new Error('Invalid session string'))
    }
    this.openConnections += 1
    let session = saved
    const connection: TelegramConnection = {
      telegram: this.telegram,
      signInWithQr: async (options) => {
        this.requireNetwork()
        if (this.refusesKey) throw new TelegramRefusal('API_ID_INVALID')
        const done = Promise.withResolvers<void>()
        options.signal.addEventListener('abort', () => done.reject(options.signal.reason as Error))
        this.waiting = { options, done }
        this.renewCode()
        await done.promise
        await this.checkPassword(options)
        session = `${SESSION_PREFIX}${this.nextSession++}`
        this.devices.add(session)
      },
      account: () =>
        this.answer(() => {
          this.requireSession(session)
          return { name: this.name, isPremium: this.isPremium }
        }),
      exportSession: () => this.answer(() => this.requireSession(session)),
      signOut: () => this.answer(() => void this.devices.delete(this.requireSession(session))),
      close: () => {
        this.openConnections -= 1
        return Promise.resolve()
      },
    }
    return Promise.resolve(connection)
  }

  /** The old code expired, so the server gives a new one. */
  renewCode(): void {
    const link = `tg://login?token=fake-${this.codes.length + 1}`
    this.codes.push(link)
    this.waiting?.options.onCode(link)
  }

  /** The owner points the phone at the code and confirms. */
  scanCode(): void {
    this.waiting?.done.resolve()
    this.waiting = null
  }

  /** The owner ends the session from the phone. */
  endSessions(): void {
    this.devices.clear()
  }

  private async checkPassword({ askPassword }: QrSignIn): Promise<void> {
    if (this.password === null) return
    let wasWrong = false
    while ((await askPassword(this.passwordHint, wasWrong)) !== this.password) wasWrong = true
  }

  private requireSession(session: string | null): string {
    if (session === null || !this.devices.has(session)) throw new SignedOutError()
    return session
  }

  private requireNetwork(): void {
    if (!this.isOnline) throw new ConnectionLostError()
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- errors must become rejections
  private async answer<T>(act: () => T): Promise<T> {
    this.requireNetwork()
    return act()
  }
}
