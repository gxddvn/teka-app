import type { TelegramChat } from './telegram'
import type { ChatObstacle } from './types'

/** Why topics cannot be filled in this chat; null when everything is fine. */
export function findObstacle(chat: TelegramChat): ChatObstacle | null {
  if (chat.kind === 'channel') return 'channel'
  // Family files must not end up in a group of somebody else, even when its rules allow it.
  if (!chat.isMine) return 'not-mine'
  // Telegram turns an ordinary group into a supergroup when topics are switched on.
  if (chat.kind === 'basic-group') return 'basic-group'
  if (!chat.hasTopics) return 'topics-off'
  if (!chat.canManageTopics) return 'no-topic-rights'
  return chat.canSendFiles ? null : 'no-file-rights'
}

/** Only these are offered. An own group without topics is there too: they can be switched on. */
export function isOwnGroup({ kind, isMine }: TelegramChat): boolean {
  return isMine && kind !== 'channel'
}
