import { act } from '@testing-library/react'
import type { TelegramChat } from '../../../core/telegram'
import type { AccountState, PlanSummary, UploadState } from '../../../core/types'
import type { TekaApi } from '../../../shared/ipc'

export const EMPTY_PLAN: PlanSummary = {
  topics: [],
  fileCount: 0,
  size: 0,
  messageCount: 0,
  skipped: [],
  warnings: [],
  maxFileSize: 2_097_152_000,
}

export const SIGNED_IN: AccountState = { step: 'signed-in', name: 'Оля', isPremium: false }

export const FAMILY_CHAT: TelegramChat = {
  id: -1001,
  title: 'Сімейний архів',
  kind: 'supergroup',
  hasTopics: true,
  canManageTopics: true,
  canSendFiles: true,
}

const unexpected = () => Promise.reject(new Error('Not expected in this test'))

export interface FakeMain {
  /** Main tells the window about a new account state. */
  changeAccount: (state: AccountState) => void
  changeUpload: (state: UploadState) => void
}

/** Puts a fake `window.teka` in place; a test overrides only what it checks. */
export function installFakeApi(api: Partial<TekaApi<File>> = {}): FakeMain {
  const accountListeners = new Set<(state: AccountState) => void>()
  const uploadListeners = new Set<(state: UploadState) => void>()
  window.teka = {
    appInfo: () => Promise.resolve({ version: '1.0.0' }),
    chooseFolder: () => Promise.resolve(null),
    openDroppedFolder: unexpected,
    lastFolder: () => Promise.resolve(null),
    buildPlan: () => Promise.resolve({ ok: true, plan: EMPTY_PLAN }),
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
    uploadState: () => Promise.resolve({ step: 'idle' }),
    onUploadState: (listener) => {
      uploadListeners.add(listener)
      return () => void uploadListeners.delete(listener)
    },
    startUpload: unexpected,
    closeReport: unexpected,
    ...api,
  }
  return {
    changeAccount: (state) => act(() => accountListeners.forEach((listen) => listen(state))),
    changeUpload: (state) => act(() => uploadListeners.forEach((listen) => listen(state))),
  }
}
