import type { CallOptions, Telegram, TelegramTopic } from './telegram'
import { cleanTitle } from './topic-title'

/** Where the files of one planned topic will go. */
export interface TopicTarget {
  /** `closed`: the topic is there, but Telegram takes no messages for it. */
  state: 'new' | 'existing' | 'closed'
  /** Null for a new topic. */
  topic: TelegramTopic | null
  /** There are several topics with this title, and `topic` is only one of them. */
  hasTwins: boolean
}

/** Finds topics by the title that a folder has, no matter how their Unicode is composed. */
export function topicMatcher(topics: readonly TelegramTopic[]): (title: string) => TopicTarget {
  const byTitle = Map.groupBy(topics, ({ title }) => cleanTitle(title))
  return (title) => {
    const twins = byTitle.get(cleanTitle(title)) ?? []
    // The oldest one wins, so every launch picks the same topic. A closed one is the last resort.
    const [topic] = twins.toSorted(
      (a, b) => Number(a.isClosed) - Number(b.isClosed) || a.createdAt - b.createdAt || a.id - b.id,
    )
    if (!topic) return { state: 'new', topic: null, hasTwins: false }
    return { state: topic.isClosed ? 'closed' : 'existing', topic, hasTwins: twins.length > 1 }
  }
}

/** Topics of one chat during an upload: finds the right one or makes it. */
export class ChatTopics {
  /** Null while it is not known for sure what is in the chat. */
  private topics: TelegramTopic[] | null = null

  constructor(
    private readonly telegram: Pick<Telegram, 'listTopics' | 'createTopic'>,
    private readonly chatId: number,
  ) {}

  /** May be called again after any error and never makes a second topic with the same title. */
  async open(title: string, options?: CallOptions): Promise<TopicTarget> {
    const topics = (this.topics ??= await this.telegram.listTopics(this.chatId, options))
    const target = topicMatcher(topics)(title)
    if (target.state !== 'new') return target

    // Without an answer the topic may still have been made, so the next try looks at the list.
    this.topics = null
    const topic = await this.telegram.createTopic(this.chatId, title, options)
    this.topics = [...topics, topic]
    return { state: 'existing', topic, hasTwins: false }
  }
}
