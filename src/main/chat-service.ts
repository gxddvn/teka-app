import type { ChatListResult, ChatResult } from '../core/types'
import type { AccountService } from './account-service'
import type { SettingsStore } from './settings'
import { toTelegramProblem } from './telegram-problem'

export interface ChatServiceDeps {
  account: Pick<AccountService, 'use'>
  settings: Pick<SettingsStore, 'read' | 'update'>
}

/** Knows which group the files go to. It is remembered by id, because a name can change. */
export class ChatService {
  constructor(private readonly deps: ChatServiceDeps) {}

  async list(): Promise<ChatListResult> {
    try {
      return { ok: true, chats: await this.deps.account.use((telegram) => telegram.listChats()) }
    } catch (error) {
      return { ok: false, problem: toTelegramProblem(error) }
    }
  }

  async select(chatId: number): Promise<ChatResult> {
    const result = await this.ask(chatId)
    if (result.ok && result.chat) await this.deps.settings.update({ lastChatId: result.chat.id })
    return result
  }

  async selected(): Promise<ChatResult> {
    const { lastChatId } = await this.deps.settings.read()
    return lastChatId === null ? { ok: true, chat: null } : this.ask(lastChatId)
  }

  private async ask(chatId: number): Promise<ChatResult> {
    try {
      const chat = await this.deps.account.use((telegram) => telegram.getChat(chatId))
      return { ok: true, chat }
    } catch (error) {
      return { ok: false, problem: toTelegramProblem(error) }
    }
  }
}
