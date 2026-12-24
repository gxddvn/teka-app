/**
 * The only list of actions the window may ask the system for.
 * Main validates the arguments of every channel, the preload exposes one function per channel.
 */
export interface IpcContract {
  'app:info': { args: []; result: AppInfo }
}

export type IpcChannel = keyof IpcContract
export type IpcArgs<C extends IpcChannel> = IpcContract[C]['args']
export type IpcResult<C extends IpcChannel> = IpcContract[C]['result']

export interface AppInfo {
  version: string
}

/** What the window sees as `window.teka`. */
export interface TekaApi {
  appInfo(): Promise<AppInfo>
}
