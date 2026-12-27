import type { IpcMainInvokeEvent } from 'electron'
import { expect, test, vi } from 'vitest'
import {
  noArgs,
  oneAbsolutePath,
  integerAndFlag,
  oneInteger,
  oneLanguage,
  oneText,
  registerIpc,
  sendToWindows,
  twoTexts,
  type IpcHandlers,
} from './ipc'

type Listener = (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown

function setup(options: { trusted?: boolean } = {}) {
  const listeners = new Map<string, Listener>()
  const handle = vi.fn(() => ({ version: '1.0.0' }))
  const openFolder = vi.fn((path: string) => ({
    ok: true as const,
    path,
    name: 'x',
    contents: { archives: 0, folders: 0, files: 0 },
  }))
  const setLanguage = vi.fn()
  const saveKey = vi.fn()
  const sendPassword = vi.fn()
  const selectChat = vi.fn(() => ({ ok: true as const, chat: null }))
  const handlers: IpcHandlers = {
    'app:info': { parse: noArgs, handle },
    'app:show-log': { parse: noArgs, handle: () => undefined },
    'app:language': { parse: noArgs, handle: () => 'uk' },
    'app:set-language': { parse: oneLanguage, handle: setLanguage },
    'folder:choose': { parse: noArgs, handle: () => null },
    'folder:open': { parse: oneAbsolutePath, handle: openFolder },
    'folder:last': { parse: noArgs, handle: () => null },
    'account:state': { parse: noArgs, handle: () => ({ step: 'signed-out', problem: null }) },
    'account:save-key': { parse: twoTexts, handle: saveKey },
    'account:change-key': { parse: noArgs, handle: () => undefined },
    'account:sign-in': { parse: noArgs, handle: () => undefined },
    'account:cancel-sign-in': { parse: noArgs, handle: () => undefined },
    'account:send-password': { parse: oneText, handle: sendPassword },
    'account:sign-out': { parse: noArgs, handle: () => true },
    'chat:list': { parse: noArgs, handle: () => ({ ok: true, chats: [] }) },
    'chat:select': { parse: oneInteger, handle: selectChat },
    'chat:selected': { parse: noArgs, handle: () => ({ ok: true, chat: null }) },
    'chat:topics': { parse: oneInteger, handle: () => ({ ok: true, topics: [] }) },
    'work:state': { parse: noArgs, handle: () => ({ step: 'idle', problem: null }) },
    'work:prepare': { parse: oneInteger, handle: () => undefined },
    'work:prepare-again': { parse: noArgs, handle: () => undefined },
    'work:go-on': { parse: noArgs, handle: () => undefined },
    'work:unfinished': { parse: noArgs, handle: () => null },
    'work:cancel': { parse: noArgs, handle: () => undefined },
    'work:begin': { parse: integerAndFlag, handle: () => undefined },
    'work:pause': { parse: noArgs, handle: () => undefined },
    'work:resume': { parse: noArgs, handle: () => undefined },
    'work:abandon': { parse: noArgs, handle: () => undefined },
    'work:show-folder': { parse: noArgs, handle: () => undefined },
    'work:retry': { parse: noArgs, handle: () => undefined },
    'work:topic-files': { parse: oneInteger, handle: () => null },
  }
  registerIpc(
    { handle: (channel, listener) => void listeners.set(channel, listener) },
    handlers,
    () => options.trusted ?? true,
  )
  const invoke = async (channel: string, ...args: unknown[]) => {
    const listener = listeners.get(channel)
    if (!listener) throw new Error(`No handler registered for '${channel}'`)
    return await listener({} as IpcMainInvokeEvent, ...args)
  }
  return {
    listeners,
    handlers,
    handle,
    setLanguage,
    openFolder,
    saveKey,
    sendPassword,
    selectChat,
    invoke,
  }
}

test('registers exactly the listed channels', async () => {
  const { listeners, handlers, invoke } = setup()
  expect([...listeners.keys()]).toEqual(Object.keys(handlers))
  await expect(invoke('fs:delete', '/')).rejects.toThrow('No handler registered')
})

test('valid arguments reach the action', async () => {
  const { invoke, handle } = setup()
  await expect(invoke('app:info')).resolves.toEqual({ version: '1.0.0' })
  expect(handle).toHaveBeenCalledOnce()
})

test('wrong arguments give an error and the action does not run', async () => {
  const { invoke, handle } = setup()
  await expect(invoke('app:info', { extra: true })).rejects.toThrow('Invalid arguments')
  expect(handle).not.toHaveBeenCalled()
})

test('app:set-language takes only a language that Teka knows', async () => {
  const { invoke, setLanguage } = setup()
  for (const args of [[], ['de'], ['toString'], [null], [['en']], ['en', 'uk']]) {
    await expect(invoke('app:set-language', ...args)).rejects.toThrow('Invalid arguments')
  }
  expect(setLanguage).not.toHaveBeenCalled()
  await invoke('app:set-language', 'en')
  expect(setLanguage).toHaveBeenCalledExactlyOnceWith('en')
})

test.each([[], [''], ['relative/path'], [42], [null], [['/a']], ['/a\0b'], ['/a', '/b']])(
  'folder:open refuses wrong arguments %#',
  async (...args) => {
    const { invoke, openFolder } = setup()
    await expect(invoke('folder:open', ...args)).rejects.toThrow('Invalid arguments')
    expect(openFolder).not.toHaveBeenCalled()
  },
)

test('folder:open passes an absolute path on', async () => {
  const { invoke, openFolder } = setup()
  await invoke('folder:open', '/Users/me/Фото')
  expect(openFolder).toHaveBeenCalledExactlyOnceWith('/Users/me/Фото')
})

test.each([[], ['1'], ['1', 2], ['1', 'secret', '3'], ['1', 'x'.repeat(2000)]])(
  'account:save-key refuses wrong arguments and does not repeat them %#',
  async (...args) => {
    const { invoke, saveKey } = setup()
    await expect(invoke('account:save-key', ...args)).rejects.toThrow(
      /^Invalid arguments: expected two short texts$/,
    )
    expect(saveKey).not.toHaveBeenCalled()
  },
)

test.each([[], [42], ['secret', 'x'], ['x'.repeat(2000)]])(
  'account:send-password refuses wrong arguments and does not repeat them %#',
  async (...args) => {
    const { invoke, sendPassword } = setup()
    await expect(invoke('account:send-password', ...args)).rejects.toThrow(
      /^Invalid arguments: expected one short text$/,
    )
    expect(sendPassword).not.toHaveBeenCalled()
  },
)

test.each([[], ['-100'], [1.5], [Number.NaN], [1, 2]])(
  'chat:select refuses wrong arguments %#',
  async (...args) => {
    const { invoke, selectChat } = setup()
    await expect(invoke('chat:select', ...args)).rejects.toThrow('one whole number')
    expect(selectChat).not.toHaveBeenCalled()
  },
)

test('an event reaches every open window and skips a closed one', () => {
  const window = (closed: boolean) => ({
    isDestroyed: () => closed,
    webContents: { send: vi.fn() },
  })
  const [open, closed] = [window(false), window(true)]
  const state = { step: 'signed-out', problem: null } as const
  sendToWindows([open, closed], 'account:changed', state)
  expect(open.webContents.send).toHaveBeenCalledExactlyOnceWith('account:changed', state)
  expect(closed.webContents.send).not.toHaveBeenCalled()
})

test('an unknown sender is refused before the action', async () => {
  const { invoke, handle } = setup({ trusted: false })
  await expect(invoke('app:info')).rejects.toThrow('unknown sender')
  expect(handle).not.toHaveBeenCalled()
})
