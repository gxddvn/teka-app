import type {
  AccountState,
  ChatListResult,
  ChatResult,
  FolderResult,
  PlanResult,
  TopicListResult,
  UploadState,
} from '../core/types'

/**
 * The only list of actions the window may ask the system for.
 * Main validates the arguments of every channel, the preload exposes one function per channel.
 */
export interface IpcContract {
  'app:info': { args: []; result: AppInfo }
  /** Shows the system dialog; null when it was cancelled. */
  'folder:choose': { args: []; result: FolderResult | null }
  'folder:open': { args: [path: string]; result: FolderResult }
  /** The folder of the previous launch; null when there was none. */
  'folder:last': { args: []; result: FolderResult | null }
  /** Scans the open folder; null when a newer request took over. */
  'plan:build': { args: []; result: PlanResult | null }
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
  'upload:state': { args: []; result: UploadState }
  /** Sends the plan that is on the screen; how it goes comes as `upload:changed`. */
  'upload:start': { args: [chatId: number]; result: void }
  'upload:close-report': { args: []; result: void }
}

/** What main tells the window by itself. */
export interface IpcEvents {
  'account:changed': AccountState
  'upload:changed': UploadState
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
  appInfo(): Promise<AppInfo>
  chooseFolder(): Promise<FolderResult | null>
  openDroppedFolder(file: TFile): Promise<FolderResult>
  lastFolder(): Promise<FolderResult | null>
  buildPlan(): Promise<PlanResult | null>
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
  uploadState(): Promise<UploadState>
  /** Every change after the subscription. Returns the function that ends it. */
  onUploadState(listener: (state: UploadState) => void): () => void
  startUpload(chatId: number): Promise<void>
  closeReport(): Promise<void>
}
