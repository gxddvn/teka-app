import { expect, test, vi } from 'vitest'
import { createApi } from './api'

function setup() {
  const invoke = vi.fn().mockResolvedValue('result')
  const api = createApi({ invoke, getPathForFile: (file: { path: string }) => file.path })
  return { invoke, api }
}

test('exposes only the listed actions, never a generic invoke', () => {
  expect(Object.keys(setup().api).sort()).toEqual([
    'accountState',
    'appInfo',
    'buildPlan',
    'chooseFolder',
    'lastFolder',
    'openDroppedFolder',
    'saveAppKey',
  ])
})

test('every action calls its own channel', async () => {
  const { invoke, api } = setup()
  await api.appInfo()
  await api.chooseFolder()
  await api.lastFolder()
  await api.openDroppedFolder({ path: '/Users/me/Фото' })
  await api.buildPlan()
  await api.accountState()
  await api.saveAppKey('1', 'hash')
  expect(invoke.mock.calls).toEqual([
    ['app:info'],
    ['folder:choose'],
    ['folder:last'],
    ['folder:open', '/Users/me/Фото'],
    ['plan:build'],
    ['account:state'],
    ['account:save-key', '1', 'hash'],
  ])
})

test('something that is not on disk is not a folder', async () => {
  const { invoke, api } = setup()
  await expect(api.openDroppedFolder({ path: '' })).resolves.toMatchObject({
    problem: 'not-a-folder',
  })
  expect(invoke).not.toHaveBeenCalled()
})
