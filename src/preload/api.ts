import type { IpcArgs, IpcChannel, IpcResult, TekaApi } from '../shared/ipc'

export interface ApiDeps<TFile> {
  invoke: (channel: string, ...args: unknown[]) => Promise<unknown>
  /** Empty for something that is not on disk, such as an image dragged from a web page. */
  getPathForFile: (file: TFile) => string
}

/** One function per allowed action. The raw `invoke` never reaches the window. */
export function createApi<TFile>({ invoke, getPathForFile }: ApiDeps<TFile>): TekaApi<TFile> {
  const call = <C extends IpcChannel>(channel: C, ...args: IpcArgs<C>) =>
    invoke(channel, ...args) as Promise<IpcResult<C>>

  return {
    appInfo: () => call('app:info'),
    chooseFolder: () => call('folder:choose'),
    openDroppedFolder: (file) => {
      const path = getPathForFile(file)
      return path
        ? call('folder:open', path)
        : Promise.resolve({ ok: false, path, problem: 'not-a-folder' })
    },
    lastFolder: () => call('folder:last'),
    buildPlan: () => call('plan:build'),
    accountState: () => call('account:state'),
    saveAppKey: (apiId, apiHash) => call('account:save-key', apiId, apiHash),
  }
}
