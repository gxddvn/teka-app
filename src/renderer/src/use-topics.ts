import { useEffect, useMemo, useState } from 'react'
import type { PlanSummary, TopicListResult } from '../../core/types'
import { topicMatcher, type TopicTarget } from '../../core/topic-match'
import { useTexts } from './language'

export interface PlanTargets {
  /** Where each topic of the plan goes; null while it is not known. */
  targetOf: ((title: string) => TopicTarget) | null
  /** Telegram is being asked. */
  loading: boolean
  error: string | null
  /** Asks again, for example after a topic was opened in Telegram. */
  refresh: () => void
}

interface Answer {
  attempt: number
  chatId: number
  plan: PlanSummary
  result: TopicListResult | null
}

/** Compares the plan with the topics of the chat. */
export function useTopics(chatId: number | null, plan: PlanSummary | null): PlanTargets {
  const texts = useTexts()
  const [attempt, setAttempt] = useState(0)
  const [answer, setAnswer] = useState<Answer | null>(null)

  useEffect(() => {
    if (chatId === null || plan === null) return
    let active = true
    const finish = (result: TopicListResult | null) => {
      if (active) setAnswer({ attempt, chatId, plan, result })
    }
    window.teka.listTopics(chatId).then(finish, () => finish(null))
    return () => {
      active = false
    }
  }, [chatId, plan, attempt])

  const current = answer?.chatId === chatId && answer?.plan === plan ? answer : null
  const topics = current?.result?.ok ? current.result.topics : null
  const targetOf = useMemo(() => (topics ? topicMatcher(topics) : null), [topics])
  const loading = chatId !== null && plan !== null && current?.attempt !== attempt
  const refresh = () => setAttempt(attempt + 1)

  if (!current || targetOf || loading) return { targetOf, loading, error: null, refresh }
  const { result } = current
  const error = result && !result.ok ? texts.chat.problems[result.problem] : texts.unexpectedError
  return { targetOf: null, loading, error, refresh }
}
