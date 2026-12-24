import { expect, test, vi } from 'vitest'
import { createApi } from './api'

test('exposes only the listed actions, never a generic invoke', () => {
  const api = createApi(vi.fn())
  expect(Object.keys(api)).toEqual(['appInfo'])
})

test('calls the channel that belongs to the action', async () => {
  const invoke = vi.fn().mockResolvedValue({ version: '1.2.3' })
  await expect(createApi(invoke).appInfo()).resolves.toEqual({ version: '1.2.3' })
  expect(invoke.mock.calls).toEqual([['app:info']])
})
