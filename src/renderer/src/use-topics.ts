import { useEffect, useMemo, useState } from 'react'
import type { PlanSummary, TopicListResult } from '../../core/types'
import { topicMatcher, type TopicTarget } from '../../core/topic-match'
import { texts } from '../../shared/texts'

export interface PlanTargets {
  /** Where each topic of the plan goes; null while it is not known. */
  targetOf: ((title: string) => TopicTarget) | null
  error: string | null
}

interface Answer {
  chatId: number
  plan: PlanSummary
  result: TopicListResult | null
}

/** Compares the plan with the topics of the chat. A new plan asks Telegram again. */
export function useTopics(chatId: number | null, plan: PlanSummary | null): PlanTargets {
  const [answer, setAnswer] = useState<Answer | null>(null)

  useEffect(() => {
    if (chatId === null || plan === null) return
    let active = true
    const finish = (result: TopicListResult | null) => {
      if (active) setAnswer({ chatId, plan, result })
    }
    window.teka.listTopics(chatId).then(finish, () => finish(null))
    return () => {
      active = false
    }
  }, [chatId, plan])

  const current = answer?.chatId === chatId && answer?.plan === plan ? answer : null
  const topics = current?.result?.ok ? current.result.topics : null
  const targetOf = useMemo(() => (topics ? topicMatcher(topics) : null), [topics])

  if (!current || targetOf) return { targetOf, error: null }
  const { result } = current
  return {
    targetOf: null,
    error: result && !result.ok ? texts.chat.problems[result.problem] : texts.unexpectedError,
  }
}
