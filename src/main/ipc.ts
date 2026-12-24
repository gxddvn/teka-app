import { isAbsolute } from 'node:path'
import type { IpcMainInvokeEvent } from 'electron'
import type { IpcArgs, IpcChannel, IpcResult } from '../shared/ipc'

export interface IpcHandler<C extends IpcChannel> {
  /** Turns untrusted input into typed arguments, or throws. */
  parse: (args: unknown[]) => IpcArgs<C>
  handle: (...args: IpcArgs<C>) => IpcResult<C> | Promise<IpcResult<C>>
}

/** Every channel of the contract must have a handler: the compiler checks it. */
export type IpcHandlers = { [C in IpcChannel]: IpcHandler<C> }

export interface IpcRegistrar {
  handle(
    channel: string,
    listener: (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown,
  ): void
}

export class InvalidIpcArgsError extends Error {
  constructor(expected: string) {
    super(`Invalid arguments: expected ${expected}`)
    this.name = 'InvalidIpcArgsError'
  }
}

export function registerIpc(
  ipc: IpcRegistrar,
  handlers: IpcHandlers,
  isTrustedSender: (event: IpcMainInvokeEvent) => boolean,
): void {
  const register = <C extends IpcChannel>(channel: C) => {
    const handler: IpcHandler<C> = handlers[channel]
    ipc.handle(channel, async (event, ...args) => {
      if (!isTrustedSender(event)) throw new Error(`Channel ${channel} refused an unknown sender`)
      return await handler.handle(...handler.parse(args))
    })
  }
  for (const channel of Object.keys(handlers) as IpcChannel[]) register(channel)
}

export function noArgs(args: unknown[]): [] {
  if (args.length > 0) throw new InvalidIpcArgsError('no arguments')
  return []
}

export function oneAbsolutePath(args: unknown[]): [path: string] {
  const [path] = args
  if (args.length !== 1 || typeof path !== 'string' || !isAbsolute(path) || path.includes('\0')) {
    throw new InvalidIpcArgsError('one absolute path')
  }
  return [path]
}
