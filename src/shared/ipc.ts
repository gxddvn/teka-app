import type {
  AccountState,
  ChatListResult,
  ChatResult,
  FolderResult,
  TopicContents,
  TopicListResult,
  UnfinishedUpload,
  WorkState,
} from '../core/types'
import type { Language } from './language'
import type { System } from './system'

/**
 * The only list of actions the window may ask the system for.
 * Main validates the arguments of every channel, the preload exposes one function per channel.
 */
export interface IpcContract {
  'app:info': { args: []; result: AppInfo }
  /** Shows the log in Finder. */
  'app:show-log': { args: []; result: void }
  'app:language': { args: []; result: Language }
  /** Notifications, dialogs and the menu speak it too, and the next launches. */
  'app:set-language': { args: [language: Language]; result: void }
  /** Shows the system dialog; null when it was cancelled. */
  'folder:choose': { args: []; result: FolderResult | null }
  'folder:open': { args: [path: string]; result: FolderResult }
  /** The folder of the previous launch; null when there was none. */
  'folder:last': { args: []; result: FolderResult | null }
  'account:state': { args: []; result: AccountState }
  /** The key goes one way: main encrypts it and never sends it back. */
  'account:save-key': { args: [apiId: string, apiHash: string]; result: void }
  'account:change-key': { args: []; result: void }
  /** Starts the sign-in; its steps come as `account:changed`. */
  'account:sign-in': { args: []; result: void }
  'account:cancel-sign-in': { args: []; result: void }
  /** The second password goes straight to Telegram and is not kept. */
  'account:send-password': { args: [password: string]; result: void }
  /** False when Telegram did not confirm and the account stays signed in. */
  'account:sign-out': { args: []; result: boolean }
  /** Groups and channels of the account. */
  'chat:list': { args: []; result: ChatListResult }
  /** Remembers the chat for the next launches. */
  'chat:select': { args: [chatId: number]; result: ChatResult }
  /** The remembered chat, asked from Telegram again. */
  'chat:selected': { args: []; result: ChatResult }
  /** Topics that are already in the chat, to show what is new in the plan. */
  'chat:topics': { args: [chatId: number]; result: TopicListResult }
  'work:state': { args: []; result: WorkState }
  /** Unpacks the archives of the open folder and makes the plan; steps come as `work:changed`. */
  'work:prepare': { args: [chatId: number]; result: void }
  /** The same preparation once more, after there was no space for it. */
  'work:prepare-again': { args: []; result: void }
  /** Goes on with the unfinished upload of the open folder. */
  'work:go-on': { args: []; result: void }
  /** What an earlier launch has not finished in the open folder. */
  'work:unfinished': { args: []; result: UnfinishedUpload | null }
  /** Leaves the plan or the report, or stops the preparation. */
  'work:cancel': { args: []; result: void }
  /** Sends the plan that is on the screen; `isAgain`: also what is in Telegram already. */
  'work:begin': { args: [chatId: number, isAgain: boolean]; result: void }
  'work:pause': { args: []; result: void }
  'work:resume': { args: []; result: void }
  /** Asks the owner and stops the sending. What is in Telegram stays there. */
  'work:abandon': { args: []; result: void }
  /** Sends once more what has not got through. */
  'work:retry': { args: []; result: void }
  /** Shows the folder of the report in Finder, with everything that is done and that has stayed. */
  'work:show-folder': { args: []; result: void }
  /** Files of one topic of the plan; null when there is no such topic. */
  'work:topic-files': { args: [topicId: number]; result: TopicContents | null }
}

/** What main tells the window by itself. */
export interface IpcEvents {
  'account:changed': AccountState
  'work:changed': WorkState
}

export type IpcChannel = keyof IpcContract
export type IpcArgs<C extends IpcChannel> = IpcContract[C]['args']
export type IpcResult<C extends IpcChannel> = IpcContract[C]['result']
export type IpcEvent = keyof IpcEvents

export interface AppInfo {
  version: string
}

/** What the window sees as `window.teka`. `TFile` is the DOM `File`, unknown outside the window. */
export interface TekaApi<TFile = unknown> {
  /** Known from the start: the first screen already speaks about it. */
  readonly system: System
  appInfo(): Promise<AppInfo>
  showLog(): Promise<void>
  language(): Promise<Language>
  setLanguage(language: Language): Promise<void>
  chooseFolder(): Promise<FolderResult | null>
  openDroppedFolder(file: TFile): Promise<FolderResult>
  lastFolder(): Promise<FolderResult | null>
  accountState(): Promise<AccountState>
  /** Every change after the subscription. Returns the function that ends it. */
  onAccountState(listener: (state: AccountState) => void): () => void
  saveAppKey(apiId: string, apiHash: string): Promise<void>
  changeAppKey(): Promise<void>
  signIn(): Promise<void>
  cancelSignIn(): Promise<void>
  sendPassword(password: string): Promise<void>
  signOut(): Promise<boolean>
  listChats(): Promise<ChatListResult>
  selectChat(chatId: number): Promise<ChatResult>
  selectedChat(): Promise<ChatResult>
  listTopics(chatId: number): Promise<TopicListResult>
  workState(): Promise<WorkState>
  /** Every change after the subscription. Returns the function that ends it. */
  onWorkState(listener: (state: WorkState) => void): () => void
  prepare(chatId: number): Promise<void>
  prepareAgain(): Promise<void>
  goOn(): Promise<void>
  unfinishedUpload(): Promise<UnfinishedUpload | null>
  cancelWork(): Promise<void>
  beginUpload(chatId: number, isAgain: boolean): Promise<void>
  pauseUpload(): Promise<void>
  resumeUpload(): Promise<void>
  abandonUpload(): Promise<void>
  retryUpload(): Promise<void>
  showWorkFolder(): Promise<void>
  topicFiles(topicId: number): Promise<TopicContents | null>
}
