import { isOwnGroup } from '../core/chat-check'
import type { TelegramChat } from '../core/telegram'
import type { ChatListResult, ChatResult, TelegramProblem, TopicListResult } from '../core/types'
import type { AccountService } from './account-service'
import type { Log } from './log-file'
import type { SettingsStore } from './settings'
import { toTelegramProblem } from './telegram-problem'

type FoundChat = { ok: true; chat: TelegramChat } | Extract<ChatResult, { ok: false }>

export interface ChatServiceDeps {
  account: Pick<AccountService, 'use'>
  settings: Pick<SettingsStore, 'read' | 'update'>
  log: Pick<Log, 'problem'>
}

/** Knows which group the files go to. It is remembered by id, because a name can change. */
export class ChatService {
  constructor(private readonly deps: ChatServiceDeps) {}

  /** Only groups of the owner: nothing can go to a wrong place that is not on the list. */
  async list(): Promise<ChatListResult> {
    try {
      const chats = await this.deps.account.use((telegram) => telegram.listChats())
      return { ok: true, chats: chats.filter(isOwnGroup) }
    } catch (error) {
      return this.failed(error)
    }
  }

  async select(chatId: number): Promise<ChatResult> {
    const result = await this.ask(chatId)
    if (result.ok) await this.remember(result.chat.id)
    return result
  }

  async selected(): Promise<ChatResult> {
    const { lastChatId } = await this.deps.settings.read()
    if (lastChatId === null) return { ok: true, chat: null }
    const result = await this.ask(lastChatId)
    // An ordinary group gets a new id when topics are switched on in it.
    if (result.ok && result.chat.id !== lastChatId) await this.remember(result.chat.id)
    return result
  }

  async topics(chatId: number): Promise<TopicListResult> {
    try {
      const topics = await this.deps.account.use((telegram) => telegram.listTopics(chatId))
      return { ok: true, topics }
    } catch (error) {
      return this.failed(error)
    }
  }

  private failed(error: unknown): { ok: false; problem: TelegramProblem } {
    this.deps.log.problem('Telegram has not told about chats', error)
    return { ok: false, problem: toTelegramProblem(error) }
  }

  private remember(chatId: number): Promise<void> {
    return this.deps.settings.update({ lastChatId: chatId })
  }

  private async ask(chatId: number): Promise<FoundChat> {
    try {
      const chat = await this.deps.account.use((telegram) => telegram.getChat(chatId))
      return chat ? { ok: true, chat } : { ok: false, problem: 'chat-gone' }
    } catch (error) {
      return this.failed(error)
    }
  }
}
