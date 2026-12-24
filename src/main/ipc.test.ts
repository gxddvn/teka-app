import type { IpcMainInvokeEvent } from 'electron'
import { expect, test, vi } from 'vitest'
import { noArgs, registerIpc, type IpcHandlers } from './ipc'

type Listener = (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown

function setup(options: { trusted?: boolean } = {}) {
  const listeners = new Map<string, Listener>()
  const handle = vi.fn(() => ({ version: '1.0.0' }))
  const handlers: IpcHandlers = { 'app:info': { parse: noArgs, handle } }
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
  return { listeners, handle, invoke }
}

test('registers exactly the listed channels', async () => {
  const { listeners, invoke } = setup()
  expect([...listeners.keys()]).toEqual(['app:info'])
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

test('an unknown sender is refused before the action', async () => {
  const { invoke, handle } = setup({ trusted: false })
  await expect(invoke('app:info')).rejects.toThrow('unknown sender')
  expect(handle).not.toHaveBeenCalled()
})
