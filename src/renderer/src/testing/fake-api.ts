import { act } from '@testing-library/react'
import type { TelegramChat } from '../../../core/telegram'
import type { AccountState, FolderResult, PlanSummary, WorkState } from '../../../core/types'
import type { TekaApi } from '../../../shared/ipc'

export const EMPTY_PLAN: PlanSummary = {
  sources: [],
  fileCount: 0,
  size: 0,
  sentFiles: 0,
  sentSize: 0,
  inCloud: { files: 0, bytes: 0 },
  changed: [],
  missing: [],
  split: [],
  skipped: [],
  warnings: [],
  leavesBehind: false,
  maxFileSize: 2_097_152_000,
}

export const SIGNED_IN: AccountState = { step: 'signed-in', name: 'Оля', isPremium: false }

export const PHOTOS: Extract<FolderResult, { ok: true }> = {
  ok: true,
  path: '/Users/me/Фото',
  name: 'Фото',
  contents: { archives: 2, folders: 1, files: 0 },
}

export const FAMILY_CHAT: TelegramChat = {
  id: -1001,
  title: 'Сімейний архів',
  kind: 'supergroup',
  isMine: true,
  hasTopics: true,
  canManageTopics: true,
  canSendFiles: true,
}

const unexpected = () => Promise.reject(new Error('Not expected in this test'))

export interface FakeMain {
  /** Main tells the window about a new account state. */
  changeAccount: (state: AccountState) => void
  changeWork: (state: WorkState) => void
}

/** Puts a fake `window.teka` in place; a test overrides only what it checks. */
export function installFakeApi(api: Partial<TekaApi<File>> = {}): FakeMain {
  const accountListeners = new Set<(state: AccountState) => void>()
  const workListeners = new Set<(state: WorkState) => void>()
  // Not in jsdom.
  Element.prototype.scrollIntoView = () => undefined
  window.teka = {
    system: 'mac',
    appInfo: () => Promise.resolve({ version: '1.0.0' }),
    showLog: unexpected,
    language: () => Promise.resolve('uk'),
    setLanguage: () => Promise.resolve(),
    chooseFolder: () => Promise.resolve(null),
    openDroppedFolder: unexpected,
    lastFolder: () => Promise.resolve(null),
    accountState: () => Promise.resolve(SIGNED_IN),
    onAccountState: (listener) => {
      accountListeners.add(listener)
      return () => void accountListeners.delete(listener)
    },
    saveAppKey: unexpected,
    changeAppKey: unexpected,
    signIn: unexpected,
    cancelSignIn: unexpected,
    sendPassword: unexpected,
    signOut: unexpected,
    listChats: () => Promise.resolve({ ok: true, chats: [] }),
    selectChat: unexpected,
    selectedChat: () => Promise.resolve({ ok: true, chat: null }),
    listTopics: () => Promise.resolve({ ok: true, topics: [] }),
    workState: () => Promise.resolve({ step: 'idle', problem: null }),
    onWorkState: (listener) => {
      workListeners.add(listener)
      return () => void workListeners.delete(listener)
    },
    prepare: unexpected,
    prepareAgain: unexpected,
    goOn: unexpected,
    unfinishedUpload: () => Promise.resolve(null),
    cancelWork: unexpected,
    beginUpload: unexpected,
    pauseUpload: unexpected,
    resumeUpload: unexpected,
    abandonUpload: unexpected,
    retryUpload: unexpected,
    showWorkFolder: unexpected,
    topicFiles: unexpected,
    ...api,
  }
  return {
    changeAccount: (state) => act(() => accountListeners.forEach((listen) => listen(state))),
    changeWork: (state) => act(() => workListeners.forEach((listen) => listen(state))),
  }
}
