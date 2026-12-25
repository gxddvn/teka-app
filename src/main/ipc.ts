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

/** Long enough for anything the owner may type or paste into a field. */
const MAX_TEXT_LENGTH = 1024

/** Two short strings typed by the owner. The error never repeats them. */
export function twoTexts(args: unknown[]): [string, string] {
  const [first, second] = args
  if (args.length !== 2 || !isShortText(first) || !isShortText(second)) {
    throw new InvalidIpcArgsError('two short texts')
  }
  return [first, second]
}

function isShortText(value: unknown): value is string {
  return typeof value === 'string' && value.length <= MAX_TEXT_LENGTH
}

export function oneAbsolutePath(args: unknown[]): [path: string] {
  const [path] = args
  if (args.length !== 1 || typeof path !== 'string' || !isAbsolute(path) || path.includes('\0')) {
    throw new InvalidIpcArgsError('one absolute path')
  }
  return [path]
}
