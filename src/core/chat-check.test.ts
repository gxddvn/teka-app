import { expect, test } from 'vitest'
import { findObstacle } from './chat-check'
import type { TelegramChat } from './telegram'
import type { ChatObstacle } from './types'

const GOOD: TelegramChat = {
  id: -1001,
  title: 'Архів',
  kind: 'supergroup',
  hasTopics: true,
  canManageTopics: true,
  canSendFiles: true,
}

test.each<[string, Partial<TelegramChat>, ChatObstacle | null]>([
  ['a group with topics', {}, null],
  ['a channel', { kind: 'channel', hasTopics: false }, 'channel'],
  ['a channel of my own', { kind: 'channel', hasTopics: true }, 'channel'],
  ['an ordinary group', { kind: 'basic-group', hasTopics: false }, 'basic-group'],
  ['a group with topics switched off', { hasTopics: false }, 'topics-off'],
  ['no right to manage topics', { canManageTopics: false }, 'no-topic-rights'],
  ['no right to send files', { canSendFiles: false }, 'no-file-rights'],
  // The first thing to fix goes first: rights mean nothing until there are topics.
  ['no topics and no rights', { hasTopics: false, canManageTopics: false }, 'topics-off'],
])('%s', (_name, changes, obstacle) => {
  expect(findObstacle({ ...GOOD, ...changes })).toBe(obstacle)
})
