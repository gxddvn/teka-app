import type { PlanSummary } from '../../../core/types'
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

/** Puts a fake `window.teka` in place; a test overrides only what it checks. */
export function installFakeApi(api: Partial<TekaApi<File>> = {}): void {
  window.teka = {
    appInfo: () => Promise.resolve({ version: '1.0.0' }),
    chooseFolder: () => Promise.resolve(null),
    openDroppedFolder: () => Promise.reject(new Error('Not expected in this test')),
    lastFolder: () => Promise.resolve(null),
    buildPlan: () => Promise.resolve({ ok: true, plan: EMPTY_PLAN }),
    accountState: () => Promise.resolve({ step: 'signed-out' }),
    saveAppKey: () => Promise.reject(new Error('Not expected in this test')),
    ...api,
  }
}
