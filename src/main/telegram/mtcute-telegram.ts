import { MtPeerNotFoundError, type Chat, type TelegramClient } from '@mtcute/node'
import {
  TelegramRefusal,
  type CallOptions,
  type ChatKind,
  type Telegram,
  type TelegramChat,
} from '../../core/telegram'
import { translated } from './errors'

/** Refusals that mean: this account cannot see the chat. */
const NO_CHAT = new Set([
  'CHANNEL_INVALID',
  'CHANNEL_PRIVATE',
  'CHAT_ID_INVALID',
  'PEER_ID_INVALID',
])

const KINDS: Partial<Record<Chat['chatType'], ChatKind>> = {
  group: 'basic-group',
  supergroup: 'supergroup',
  channel: 'channel',
  // A group where only admins write; for the upload it is the same as a channel.
  gigagroup: 'channel',
}

/** The real Telegram behind the interface that the logic knows. */
export class MtcuteTelegram implements Pick<Telegram, 'listChats' | 'getChat'> {
  constructor(private readonly client: TelegramClient) {}

  async listChats({ signal }: CallOptions = {}): Promise<TelegramChat[]> {
    return translated(async () => {
      const chats = new Map<number, TelegramChat>()
      for await (const { peer } of this.client.iterDialogs({ archived: 'keep' })) {
        signal?.throwIfAborted()
        const chat = peer.type === 'chat' ? toChat(peer) : null
        if (chat) chats.set(chat.id, chat)
      }
      return [...chats.values()]
    }, signal)
  }

  async getChat(chatId: number, options: CallOptions = {}): Promise<TelegramChat | null> {
    const chat = await this.findChat(chatId, options)
    // A basic group that got topics became another chat with another id.
    const movedTo = chat?.migratedToId ?? null
    const current = movedTo === null ? chat : await this.findChat(movedTo, options)
    return current && toChat(current)
  }

  private async findChat(chatId: number, options: CallOptions): Promise<Chat | null> {
    const ask = () => translated(() => this.client.getChat(chatId), options.signal)
    try {
      return await ask().catch(async (error: unknown) => {
        if (!isUnknownPeer(error)) throw error
        // After a launch the library knows no chats; the list teaches it how to reach them.
        await this.listChats(options)
        return ask()
      })
    } catch (error) {
      if (isUnknownPeer(error)) return null
      if (error instanceof TelegramRefusal && NO_CHAT.has(error.code)) return null
      throw error
    }
  }
}

function isUnknownPeer(error: unknown): boolean {
  return error instanceof MtPeerNotFoundError
}

/** Null for a chat that cannot be a destination: one the account has left, or a special kind. */
function toChat(chat: Chat): TelegramChat | null {
  const kind = KINDS[chat.chatType]
  if (!kind || !chat.isMember || chat.isLikelyUnavailable) return null
  const { isCreator, adminRights, permissions, defaultPermissions } = chat
  // Restrictions are personal ones and ones for everybody; admins are free from both.
  const limits = [permissions, defaultPermissions].filter((limit) => limit !== null)
  const isAdmin = isCreator || adminRights !== null
  return {
    id: chat.id,
    title: chat.title,
    kind,
    hasTopics: chat.isForum,
    canManageTopics:
      isCreator ||
      (adminRights?.manageTopics ?? false) ||
      (!isAdmin && limits.every((limit) => limit.canManageTopics)),
    canSendFiles:
      isAdmin ||
      limits.every(
        (limit) =>
          limit.canSendText && limit.canSendFiles && limit.canSendPhotos && limit.canSendVideos,
      ),
  }
}
