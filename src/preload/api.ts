import type { IpcArgs, IpcChannel, IpcResult, TekaApi } from '../shared/ipc'

type Invoke = (channel: string, ...args: unknown[]) => Promise<unknown>

/** One function per allowed action. The raw `invoke` never reaches the window. */
export function createApi(invoke: Invoke): TekaApi {
  const call = <C extends IpcChannel>(channel: C, ...args: IpcArgs<C>) =>
    invoke(channel, ...args) as Promise<IpcResult<C>>

  return {
    appInfo: () => call('app:info'),
  }
}
