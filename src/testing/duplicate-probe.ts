import { bytesContent } from '../core/bytes-content'
import { DuplicateMessageError, type OutgoingContent, type Telegram } from '../core/telegram'
import { ChatTopics } from '../core/topic-match'
import { newRandomId } from '../core/upload-journal'

/** How long after the first message the same one is sent again. */
const REPEATS = [
  { after: 'at once', ms: 0 },
  { after: '1 hour', ms: 3_600_000 },
  { after: '24 hours', ms: 86_400_000 },
] as const

/** Letters that macOS stores in two pieces, signs, an emoji: the name has to come back the same. */
const TRICKY_NAME = 'Їжак «й» №1 – 100% 🦔.txt'.normalize('NFD')

export interface ProbeMessage {
  kind: 'text' | 'document'
  name: string
  after: (typeof REPEATS)[number]['after']
  randomId: string
  messageId: number
  sentAt: number
  /** Null until the time has come. */
  repeat: { at: number; outcome: string } | null
}

export interface ProbeState {
  topicId: number
  messages: ProbeMessage[]
}

export interface ProbeDeps {
  telegram: Telegram
  chatId: number
  /** What an earlier launch has saved. */
  saved: ProbeState | null
  save: (state: ProbeState) => Promise<void>
  log: (line: string) => void
  now?: () => number
}

/**
 * Asks the real server what nobody documents: how long it refuses a second message with the same
 * number. Sends six tiny messages to a topic of its own and repeats each of them once. May be run
 * any number of times: a launch does only what is due.
 */
export async function runDuplicateProbe(deps: ProbeDeps): Promise<ProbeState> {
  const { telegram, chatId, save, log, now = Date.now } = deps
  const state = deps.saved ?? { topicId: await openTopic(telegram, chatId), messages: [] }

  const send = async ({ kind, name, randomId }: ProbeMessage) => {
    const content: OutgoingContent =
      kind === 'text'
        ? { kind, text: name }
        : { kind, file: await telegram.upload(bytesContent(name, Buffer.from('teka'))) }
    const message = { chatId, topicId: state.topicId, randomId: BigInt(randomId), content }
    return telegram.send(message)
  }

  if (state.messages.length === 0) {
    for (const { after } of REPEATS) {
      for (const kind of ['text', 'document'] as const) {
        const name = kind === 'text' ? `Проба: ${after}` : TRICKY_NAME.replace('1', after)
        const randomId = String(newRandomId())
        const message = { kind, name, after, randomId, messageId: 0, sentAt: now(), repeat: null }
        const { messageId } = await send(message)
        state.messages.push({ ...message, messageId })
      }
    }
    await save(state)
    await lookBack(deps, state)
  }

  for (const message of state.messages) {
    const due = message.sentAt + (REPEATS.find(({ after }) => after === message.after)?.ms ?? 0)
    if (message.repeat) {
      log(`${message.after}, ${message.kind}: ${message.repeat.outcome}`)
    } else if (now() < due) {
      log(`${message.after}, ${message.kind}: not before ${new Date(due).toLocaleString('uk')}`)
    } else {
      const outcome = await send(message).then(
        ({ messageId }) =>
          messageId === message.messageId
            ? 'the same message came back'
            : `A SECOND MESSAGE, ${String(messageId)} after ${String(message.messageId)}`,
        (error: unknown) => {
          if (error instanceof DuplicateMessageError) return 'refused as a duplicate'
          throw error
        },
      )
      message.repeat = { at: now(), outcome }
      await save(state)
      const minutes = Math.round((now() - message.sentAt) / 60_000)
      log(`${message.after}, ${message.kind}: ${outcome} (${String(minutes)} min later)`)
    }
  }
  return state
}

async function openTopic(telegram: Telegram, chatId: number): Promise<number> {
  const { topic } = await new ChatTopics(telegram, chatId).open('Проба Teka')
  if (!topic) throw new Error('There is no topic for the probe')
  return topic.id
}

/** Checks the other protection: the topic has to show what was sent, by whom and in what order. */
async function lookBack({ telegram, chatId, log }: ProbeDeps, state: ProbeState): Promise<void> {
  const { topicId, messages } = state
  const [first, ...rest] = messages
  if (!first) return
  const seen = await telegram.messagesAfter(chatId, topicId, first.messageId)
  const expected = rest.map(({ messageId, kind, name }) => ({ id: messageId, kind, name }))
  const isSame = expected.every(({ id, kind, name }, index) => {
    const found = seen[index]
    if (found?.id !== id || !found.isMine) return false
    const { content } = found
    return kind === 'text'
      ? content.kind === 'text' && content.text === name
      : content.kind === 'file' &&
          content.size === 4 &&
          content.name?.normalize() === name.normalize()
  })
  log(`the topic shows what was sent: ${isSame ? 'yes' : `NO, ${JSON.stringify(seen)}`}`)
  const topic = await telegram.getTopic(chatId, topicId)
  const last = messages.at(-1)?.messageId
  log(`the newest message is known: ${topic?.lastMessageId === last ? 'yes' : 'NO'}`)
  const gone = await telegram.getTopic(chatId, first.messageId)
  log(`a message is not a topic: ${gone === null ? 'yes' : 'NO'}`)
}
