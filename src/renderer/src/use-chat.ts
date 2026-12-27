import { useCallback, useEffect, useState } from 'react'
import { findObstacle } from '../../core/chat-check'
import type { TelegramChat } from '../../core/telegram'
import type { ChatObstacle, ChatResult } from '../../core/types'
import { useTexts } from './language'

export interface ChosenChat {
  /** Telegram is being asked about the chat. */
  loading: boolean
  chat: TelegramChat | null
  error: string | null
  /** Why files cannot go to this chat. */
  obstacle: ChatObstacle | null
  select: (chatId: number) => void
  /** The chat when files can go to it right now. */
  ready: TelegramChat | null
  /** Asks Telegram about the same chat again. */
  refresh: () => void
}

type Problem = Extract<ChatResult, { ok: false }>['problem'] | 'unexpected'

/** The group the files go to. Mounted only while the account is signed in. */
export function useChat(): ChosenChat {
  const [loading, setLoading] = useState(true)
  const [chat, setChat] = useState<TelegramChat | null>(null)
  const texts = useTexts()
  const [problem, setProblem] = useState<Problem | null>(null)

  const show = useCallback((request: Promise<ChatResult>) => {
    return request
      .then(
        (result) => {
          if (result.ok) setChat(result.chat)
          setProblem(result.ok ? null : result.problem)
        },
        () => setProblem('unexpected'),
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

  const error =
    problem && (problem === 'unexpected' ? texts.unexpectedError : texts.chat.problems[problem])
  const obstacle = chat && !error ? findObstacle(chat) : null

  return {
    loading,
    chat,
    error,
    obstacle,
    ready: loading || error || obstacle ? null : chat,
    select: (chatId) => ask(window.teka.selectChat(chatId)),
    refresh: () => ask(window.teka.selectedChat()),
  }
}
