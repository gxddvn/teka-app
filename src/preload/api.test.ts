import { expect, test, vi } from 'vitest'
import { createApi, type ApiDeps } from './api'

function setup() {
  const invoke = vi.fn().mockResolvedValue('result')
  const subscribe = vi.fn<ApiDeps<unknown>['subscribe']>(() => vi.fn())
  const api = createApi({
    system: 'mac',
    invoke,
    subscribe,
    getPathForFile: (file: { path: string }) => file.path,
  })
  return { invoke, subscribe, api }
}

test('exposes only the listed actions, never a generic invoke', () => {
  expect(Object.keys(setup().api).sort()).toEqual([
    'abandonUpload',
    'accountState',
    'appInfo',
    'beginUpload',
    'cancelSignIn',
    'cancelWork',
    'changeAppKey',
    'chooseFolder',
    'goOn',
    'language',
    'lastFolder',
    'listChats',
    'listTopics',
    'onAccountState',
    'onWorkState',
    'openDroppedFolder',
    'pauseUpload',
    'prepare',
    'prepareAgain',
    'resumeUpload',
    'retryUpload',
    'saveAppKey',
    'selectChat',
    'selectedChat',
    'sendPassword',
    'setLanguage',
    'showLog',
    'showWorkFolder',
    'signIn',
    'signOut',
    'system',
    'topicFiles',
    'unfinishedUpload',
    'workState',
  ])
})

test('every action calls its own channel', async () => {
  const { invoke, api } = setup()
  await api.appInfo()
  await api.showLog()
  await api.language()
  await api.setLanguage('en')
  await api.chooseFolder()
  await api.lastFolder()
  await api.openDroppedFolder({ path: '/Users/me/Фото' })
  await api.accountState()
  await api.saveAppKey('1', 'hash')
  await api.changeAppKey()
  await api.signIn()
  await api.cancelSignIn()
  await api.sendPassword('secret')
  await api.signOut()
  await api.listChats()
  await api.selectChat(-100)
  await api.selectedChat()
  await api.listTopics(-100)
  await api.workState()
  await api.prepare(-100)
  await api.prepareAgain()
  await api.goOn()
  await api.unfinishedUpload()
  await api.cancelWork()
  await api.beginUpload(-100, true)
  await api.pauseUpload()
  await api.resumeUpload()
  await api.abandonUpload()
  await api.retryUpload()
  await api.showWorkFolder()
  await api.topicFiles(3)
  expect(invoke.mock.calls).toEqual([
    ['app:info'],
    ['app:show-log'],
    ['app:language'],
    ['app:set-language', 'en'],
    ['folder:choose'],
    ['folder:last'],
    ['folder:open', '/Users/me/Фото'],
    ['account:state'],
    ['account:save-key', '1', 'hash'],
    ['account:change-key'],
    ['account:sign-in'],
    ['account:cancel-sign-in'],
    ['account:send-password', 'secret'],
    ['account:sign-out'],
    ['chat:list'],
    ['chat:select', -100],
    ['chat:selected'],
    ['chat:topics', -100],
    ['work:state'],
    ['work:prepare', -100],
    ['work:prepare-again'],
    ['work:go-on'],
    ['work:unfinished'],
    ['work:cancel'],
    ['work:begin', -100, true],
    ['work:pause'],
    ['work:resume'],
    ['work:abandon'],
    ['work:retry'],
    ['work:show-folder'],
    ['work:topic-files', 3],
  ])
})

test('changes of the account reach the listener until it unsubscribes', () => {
  const { subscribe, api } = setup()
  const listener = vi.fn()
  const unsubscribe = api.onAccountState(listener)
  expect(subscribe).toHaveBeenCalledExactlyOnceWith('account:changed', expect.any(Function))
  subscribe.mock.calls[0]?.[1]({ step: 'signed-out', problem: null })
  expect(listener).toHaveBeenCalledExactlyOnceWith({ step: 'signed-out', problem: null })
  expect(unsubscribe).toBe(subscribe.mock.results[0]?.value)
})

test('something that is not on disk is not a folder', async () => {
  const { invoke, api } = setup()
  await expect(api.openDroppedFolder({ path: '' })).resolves.toMatchObject({
    problem: 'not-a-folder',
  })
  expect(invoke).not.toHaveBeenCalled()
})
