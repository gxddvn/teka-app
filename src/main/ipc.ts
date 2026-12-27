import { isAbsolute } from 'node:path'
import type { IpcMainInvokeEvent } from 'electron'
import type { IpcArgs, IpcChannel, IpcEvent, IpcEvents, IpcResult } from '../shared/ipc'
import { isLanguage, type Language } from '../shared/language'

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

interface EventTarget {
  isDestroyed: () => boolean
  webContents: { send: (channel: string, payload: unknown) => void }
}

/** Tells every open window about a change. */
export function sendToWindows<E extends IpcEvent>(
  windows: EventTarget[],
  channel: E,
  payload: IpcEvents[E],
): void {
  for (const window of windows) {
    if (!window.isDestroyed()) window.webContents.send(channel, payload)
  }
}

export function noArgs(args: unknown[]): [] {
  if (args.length > 0) throw new InvalidIpcArgsError('no arguments')
  return []
}

/** Long enough for anything the owner may type or paste into a field. */
const MAX_TEXT_LENGTH = 1024

/** One short string typed by the owner. The error never repeats it. */
export function oneText(args: unknown[]): [string] {
  const [text] = args
  if (args.length !== 1 || !isShortText(text)) throw new InvalidIpcArgsError('one short text')
  return [text]
}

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

export function oneInteger(args: unknown[]): [value: number] {
  const [value] = args
  if (args.length !== 1 || typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new InvalidIpcArgsError('one whole number')
  }
  return [value]
}

export function integerAndFlag(args: unknown[]): [value: number, flag: boolean] {
  const [value, flag] = args
  if (args.length !== 2 || !Number.isSafeInteger(value) || typeof flag !== 'boolean') {
    throw new InvalidIpcArgsError('one whole number and yes or no')
  }
  return [value as number, flag]
}

export function oneLanguage(args: unknown[]): [language: Language] {
  const [language] = args
  if (args.length !== 1 || !isLanguage(language)) throw new InvalidIpcArgsError('one language')
  return [language]
}

export function oneAbsolutePath(args: unknown[]): [path: string] {
  const [path] = args
  if (args.length !== 1 || typeof path !== 'string' || !isAbsolute(path) || path.includes('\0')) {
    throw new InvalidIpcArgsError('one absolute path')
  }
  return [path]
}
