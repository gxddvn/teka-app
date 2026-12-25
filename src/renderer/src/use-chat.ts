import { useCallback, useEffect, useState } from 'react'
import { findObstacle } from '../../core/chat-check'
import type { TelegramChat } from '../../core/telegram'
import type { ChatObstacle, ChatResult } from '../../core/types'
import { texts } from '../../shared/texts'

export interface ChosenChat {
  /** Telegram is being asked about the chat. */
  loading: boolean
  chat: TelegramChat | null
  error: string | null
  /** Why files cannot go to this chat. */
  obstacle: ChatObstacle | null
  select: (chatId: number) => void
  /** Asks Telegram about the same chat again. */
  refresh: () => void
}

/** The group the files go to. Mounted only while the account is signed in. */
export function useChat(): ChosenChat {
  const [loading, setLoading] = useState(true)
  const [chat, setChat] = useState<TelegramChat | null>(null)
  const [error, setError] = useState<string | null>(null)

  const show = useCallback((request: Promise<ChatResult>) => {
    return request
      .then(
        (result) => {
          if (result.ok) setChat(result.chat)
          setError(result.ok ? null : texts.chat.problems[result.problem])
        },
        () => setError(texts.unexpectedError),
      )
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    void show(window.teka.selectedChat())
  }, [show])

  const ask = (request: Promise<ChatResult>) => {
    setLoading(true)
    void show(request)
  }

  return {
    loading,
    chat,
    error,
    obstacle: chat && !error ? findObstacle(chat) : null,
    select: (chatId) => ask(window.teka.selectChat(chatId)),
    refresh: () => ask(window.teka.selectedChat()),
  }
}
