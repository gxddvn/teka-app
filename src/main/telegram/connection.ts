import type { Telegram } from '../../core/telegram'
import type { AppKey } from '../app-key'

export interface AccountInfo {
  name: string
  isPremium: boolean
}

export interface QrSignIn {
  /** A new code for the phone to scan. It comes again every time the old one expires. */
  onCode: (link: string) => void
  /** Asks the owner for the second password. Called again when the last one was wrong. */
  askPassword: (hint: string | null, wasWrong: boolean) => Promise<string>
  signal: AbortSignal
}

/**
 * One line to Telegram: signing in and out, and the work with chats. Its methods throw the errors of src/core/telegram.ts.
 * The session gives full access to the account, so it goes only to the encrypted file.
 */
/** Reading the history of a topic comes with resuming an upload (TEKA-024). */
export type AccountTelegram = Omit<Telegram, 'topicHistory'>

export interface TelegramConnection {
  /** Works only after signing in. */
  telegram: AccountTelegram
  signInWithQr: (options: QrSignIn) => Promise<void>
  /** Asks the server, so it also finds out that the session was ended from another device. */
  account: () => Promise<AccountInfo>
  exportSession: () => Promise<string>
  /** Ends the session on the server: it disappears from the list of devices. */
  signOut: (signal: AbortSignal) => Promise<void>
  close: () => Promise<void>
}

/** Without a session the connection is good only for signing in. */
export type Connect = (key: AppKey, session: string | null) => Promise<TelegramConnection>
