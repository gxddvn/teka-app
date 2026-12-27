import { BaseTelegramClient, MemoryStorage, networkMiddlewares, TelegramClient } from '@mtcute/node'
import { LogManager } from '@mtcute/node/utils.js'
import type { AppKey } from '../app-key'
import type { AccountInfo, QrSignIn, TelegramConnection } from './connection'
import { translated } from './errors'
import { MtcuteTelegram } from './mtcute-telegram'

export interface ClientInfo {
  appVersion: string
  deviceModel: string
  systemVersion: string
}

/** Connects to the real Telegram. Nothing here is written to disk or to the log. */
export async function connectToTelegram(
  { apiId, apiHash }: AppKey,
  session: string | null,
  { appVersion, deviceModel, systemVersion }: ClientInfo,
): Promise<TelegramConnection> {
  let connection: MtcuteConnection | null = null
  const base = new BaseTelegramClient({
    apiId,
    apiHash,
    // The library would write an open SQLite file; the app keeps the session itself, encrypted.
    storage: new MemoryStorage(),
    // The library's log may contain requests, and requests may contain secrets.
    logLevel: LogManager.OFF,
    updates: false,
    network: {
      middlewares: networkMiddlewares.basic({
        // The app waits by itself and shows it. Only parts of a file are repeated by the library.
        floodWaiter: {
          maxWait: 0,
          onBeforeWait: (_request, seconds) => connection?.telegram.reportUploadWait(seconds),
        },
        internalErrors: { maxRetries: 3 },
      }),
    },
    initConnectionOptions: {
      deviceModel,
      systemVersion,
      appVersion,
      langCode: 'uk',
      systemLangCode: 'uk',
    },
  })
  // Updates stay on in `base`: that is how the server tells that the QR code was scanned.
  const client = new TelegramClient({ client: base, disableUpdates: true })
  // Without a listener the library would print the error; the failed request reports it anyway.
  client.onError.add(() => undefined)
  if (session !== null) await client.importSession(session)
  connection = new MtcuteConnection(client)
  return connection
}

export class MtcuteConnection implements TelegramConnection {
  readonly telegram: MtcuteTelegram

  constructor(private readonly client: TelegramClient) {
    this.telegram = new MtcuteTelegram(client)
  }

  async signInWithQr({ onCode, askPassword, signal }: QrSignIn): Promise<void> {
    let wasWrong = false
    await translated(
      () =>
        this.client.signInQr({
          onUrlUpdated: (link) => onCode(link),
          password: async () =>
            askPassword(await this.client.getPasswordHint().catch(() => null), wasWrong),
          invalidPasswordCallback: () => {
            wasWrong = true
          },
          abortSignal: signal,
        }),
      signal,
    )
  }

  async account(): Promise<AccountInfo> {
    const { displayName, isPremium } = await translated(() => this.client.getMe())
    return { name: displayName, isPremium }
  }

  exportSession(): Promise<string> {
    return this.client.exportSession()
  }

  async signOut(signal: AbortSignal): Promise<void> {
    // `client.logOut()` cannot be cancelled and would wait for the network forever.
    await translated(() => this.client.call({ _: 'auth.logOut' }, { abortSignal: signal }), signal)
  }

  close(): Promise<void> {
    return this.client.destroy()
  }
}
