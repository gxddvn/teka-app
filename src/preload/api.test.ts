import { expect, test, vi } from 'vitest'
import { createApi } from './api'

function setup() {
  const invoke = vi.fn().mockResolvedValue('result')
  const api = createApi({ invoke, getPathForFile: (file: { path: string }) => file.path })
  return { invoke, api }
}

test('exposes only the listed actions, never a generic invoke', () => {
  expect(Object.keys(setup().api).sort()).toEqual([
    'appInfo',
    'buildPlan',
    'chooseFolder',
    'lastFolder',
    'openDroppedFolder',
  ])
})

test('every action calls its own channel', async () => {
  const { invoke, api } = setup()
  await api.appInfo()
  await api.chooseFolder()
  await api.lastFolder()
  await api.openDroppedFolder({ path: '/Users/me/Фото' })
  await api.buildPlan()
  expect(invoke.mock.calls).toEqual([
    ['app:info'],
    ['folder:choose'],
    ['folder:last'],
    ['folder:open', '/Users/me/Фото'],
    ['plan:build'],
  ])
})

test('something that is not on disk is not a folder', async () => {
  const { invoke, api } = setup()
  await expect(api.openDroppedFolder({ path: '' })).resolves.toMatchObject({
    problem: 'not-a-folder',
  })
  expect(invoke).not.toHaveBeenCalled()
})
