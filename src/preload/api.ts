import type { IpcArgs, IpcChannel, IpcEvent, IpcEvents, IpcResult, TekaApi } from '../shared/ipc'
import type { System } from '../shared/system'

export interface ApiDeps<TFile> {
  system: System
  invoke: (channel: string, ...args: unknown[]) => Promise<unknown>
  /** Returns the function that ends the subscription. */
  subscribe: (channel: string, listener: (payload: unknown) => void) => () => void
  /** Empty for something that is not on disk, such as an image dragged from a web page. */
  getPathForFile: (file: TFile) => string
}

/** One function per allowed action. The raw `invoke` never reaches the window. */
export function createApi<TFile>({
  system,
  invoke,
  subscribe,
  getPathForFile,
}: ApiDeps<TFile>): TekaApi<TFile> {
  const call = <C extends IpcChannel>(channel: C, ...args: IpcArgs<C>) =>
    invoke(channel, ...args) as Promise<IpcResult<C>>
  const listen = <E extends IpcEvent>(channel: E, listener: (payload: IpcEvents[E]) => void) =>
    subscribe(channel, (payload) => listener(payload as IpcEvents[E]))

  return {
    system,
    appInfo: () => call('app:info'),
    showLog: () => call('app:show-log'),
    language: () => call('app:language'),
    setLanguage: (language) => call('app:set-language', language),
    chooseFolder: () => call('folder:choose'),
    openDroppedFolder: (file) => {
      const path = getPathForFile(file)
      return path
        ? call('folder:open', path)
        : Promise.resolve({ ok: false, path, problem: 'not-a-folder' })
    },
    lastFolder: () => call('folder:last'),
    accountState: () => call('account:state'),
    onAccountState: (listener) => listen('account:changed', listener),
    saveAppKey: (apiId, apiHash) => call('account:save-key', apiId, apiHash),
    changeAppKey: () => call('account:change-key'),
    signIn: () => call('account:sign-in'),
    cancelSignIn: () => call('account:cancel-sign-in'),
    sendPassword: (password) => call('account:send-password', password),
    signOut: () => call('account:sign-out'),
    listChats: () => call('chat:list'),
    selectChat: (chatId) => call('chat:select', chatId),
    selectedChat: () => call('chat:selected'),
    listTopics: (chatId) => call('chat:topics', chatId),
    workState: () => call('work:state'),
    onWorkState: (listener) => listen('work:changed', listener),
    prepare: (chatId) => call('work:prepare', chatId),
    prepareAgain: () => call('work:prepare-again'),
    goOn: () => call('work:go-on'),
    unfinishedUpload: () => call('work:unfinished'),
    cancelWork: () => call('work:cancel'),
    beginUpload: (chatId, isAgain) => call('work:begin', chatId, isAgain),
    pauseUpload: () => call('work:pause'),
    resumeUpload: () => call('work:resume'),
    abandonUpload: () => call('work:abandon'),
    retryUpload: () => call('work:retry'),
    showWorkFolder: () => call('work:show-folder'),
    topicFiles: (topicId) => call('work:topic-files', topicId),
  }
}
