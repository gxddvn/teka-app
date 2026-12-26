import { expect, test } from 'vitest'
import { findObstacle, isOwnGroup } from './chat-check'
import type { TelegramChat } from './telegram'
import type { ChatObstacle } from './types'

const GOOD: TelegramChat = {
  id: -1001,
  title: 'Архів',
  kind: 'supergroup',
  isMine: true,
  hasTopics: true,
  canManageTopics: true,
  canSendFiles: true,
}

test.each<[string, Partial<TelegramChat>, ChatObstacle | null]>([
  ['a group with topics', {}, null],
  ['a channel', { kind: 'channel', hasTopics: false }, 'channel'],
  ['a channel of my own', { kind: 'channel', hasTopics: true }, 'channel'],
  ['a group of somebody else', { isMine: false }, 'not-mine'],
  // Advice to switch topics on would be of no use there.
  ['a foreign group without topics', { isMine: false, hasTopics: false }, 'not-mine'],
  ['an ordinary group', { kind: 'basic-group', hasTopics: false }, 'basic-group'],
  ['a group with topics switched off', { hasTopics: false }, 'topics-off'],
  ['no right to manage topics', { canManageTopics: false }, 'no-topic-rights'],
  ['no right to send files', { canSendFiles: false }, 'no-file-rights'],
  // The first thing to fix goes first: rights mean nothing until there are topics.
  ['no topics and no rights', { hasTopics: false, canManageTopics: false }, 'topics-off'],
])('%s', (_name, changes, obstacle) => {
  expect(findObstacle({ ...GOOD, ...changes })).toBe(obstacle)
})

test.each<[string, Partial<TelegramChat>, boolean]>([
  ['an own group', {}, true],
  ['an own group that has no topics yet', { kind: 'basic-group', hasTopics: false }, true],
  ['a group of somebody else, even with all rights', { isMine: false }, false],
  ['an own channel', { kind: 'channel' }, false],
])('is offered: %s', (_name, changes, expected) => {
  expect(isOwnGroup({ ...GOOD, ...changes })).toBe(expected)
})
