import { Long, type tl } from '@mtcute/node'
import { describe, expect, test } from 'vitest'
import { rpcError, stubClient } from '../../testing/stub-client'
import { MtcuteTelegram } from './mtcute-telegram'

/** The app sees a channel with id 5 under this number, as Telegram bots do. */
const markedId = (id: number) => -1000000000000 - id

function setup() {
  const stub = stubClient()
  return { ...stub, telegram: new MtcuteTelegram(stub.client) }
}

function channel(changes: Partial<tl.RawChannel> = {}): tl.RawChannel {
  return {
    _: 'channel',
    id: 5,
    accessHash: Long.fromNumber(77),
    title: 'Архів',
    photo: { _: 'chatPhotoEmpty' },
    date: 1,
    megagroup: true,
    forum: true,
    ...changes,
  }
}

function basicGroup(changes: Partial<tl.RawChat> = {}): tl.RawChat {
  return {
    _: 'chat',
    id: 9,
    title: 'Дача',
    photo: { _: 'chatPhotoEmpty' },
    participantsCount: 2,
    date: 1,
    version: 1,
    ...changes,
  }
}

/** One page of the chat list; the next page is empty, which ends the list. */
function dialogs(chats: (tl.RawChannel | tl.RawChat)[], users: tl.RawUser[] = []) {
  let isFirst = true
  return (): tl.messages.RawDialogs => {
    const peers: tl.TypePeer[] = isFirst
      ? [
          ...users.map(({ id }): tl.TypePeer => ({ _: 'peerUser', userId: id })),
          ...chats.map((chat): tl.TypePeer =>
            chat._ === 'chat'
              ? { _: 'peerChat', chatId: chat.id }
              : { _: 'peerChannel', channelId: chat.id },
          ),
        ]
      : []
    isFirst = false
    return {
      _: 'messages.dialogs',
      dialogs: peers.map((peer) => ({
        _: 'dialog',
        peer,
        topMessage: 0,
        readInboxMaxId: 0,
        readOutboxMaxId: 0,
        unreadCount: 0,
        unreadMentionsCount: 0,
        unreadReactionsCount: 0,
        unreadPollVotesCount: 0,
        notifySettings: { _: 'peerNotifySettings' },
      })),
      messages: [],
      chats,
      users,
    }
  }
}

const chatsOf = (...chats: tl.TypeChat[]): tl.messages.RawChats => ({ _: 'messages.chats', chats })
const nobody: Omit<tl.RawChatBannedRights, 'untilDate'> = { _: 'chatBannedRights' }

describe('the list of chats', () => {
  test('has groups and channels, but no private chats and nothing the account has left', async () => {
    const { respondWith, telegram } = setup()
    respondWith(
      'messages.getDialogs',
      dialogs(
        [
          channel({ id: 5, title: 'Архів' }),
          channel({ id: 6, title: 'Новини', megagroup: false, broadcast: true, forum: false }),
          basicGroup(),
          basicGroup({ id: 10, title: 'Стара', deactivated: true }),
          channel({ id: 7, title: 'Чужа', left: true }),
        ],
        [{ _: 'user', id: 1, firstName: 'Оля', accessHash: Long.fromNumber(1) }],
      ),
    )
    const chats = await telegram.listChats()
    expect(chats.map(({ id, title, kind, hasTopics }) => [id, title, kind, hasTopics])).toEqual([
      [markedId(5), 'Архів', 'supergroup', true],
      [markedId(6), 'Новини', 'channel', false],
      [-9, 'Дача', 'basic-group', false],
    ])
  })
})

describe('rights in a group', () => {
  const adminRights = (changes: Partial<tl.RawChatAdminRights>): tl.RawChatAdminRights => ({
    _: 'chatAdminRights',
    ...changes,
  })

  test.each<[string, Partial<tl.RawChannel>, boolean, boolean]>([
    ['the owner may do everything', { creator: true }, true, true],
    ['a member of an open group', {}, true, true],
    ['an admin with topics', { adminRights: adminRights({ manageTopics: true }) }, true, true],
    ['an admin without topics', { adminRights: adminRights({ pinMessages: true }) }, false, true],
    [
      'topics are for admins only',
      { defaultBannedRights: { ...nobody, manageTopics: true, untilDate: 0 } },
      false,
      true,
    ],
    [
      'files are for admins only',
      { defaultBannedRights: { ...nobody, sendDocs: true, untilDate: 0 } },
      true,
      false,
    ],
    [
      'this account may not send photos',
      { bannedRights: { ...nobody, sendPhotos: true, untilDate: 0 } },
      true,
      false,
    ],
    [
      'the owner is free from the common limits',
      {
        creator: true,
        defaultBannedRights: { ...nobody, manageTopics: true, sendDocs: true, untilDate: 0 },
      },
      true,
      true,
    ],
  ])('%s', async (_name, changes, canManageTopics, canSendFiles) => {
    const { respondWith, telegram } = setup()
    respondWith('messages.getDialogs', dialogs([channel(changes)]))
    await expect(telegram.listChats()).resolves.toMatchObject([{ canManageTopics, canSendFiles }])
  })
})

describe('one chat by its id', () => {
  test('is found after a launch, when the library knows no chats yet', async () => {
    const { respondWith, telegram, requests } = setup()
    // Without the secret part of the address the server does not answer.
    respondWith('channels.getChannels', ({ id: [input] }) => {
      const isKnown = input?._ === 'inputChannel' && input.accessHash.eq(77)
      if (!isKnown) throw rpcError(400, 'CHANNEL_INVALID')
      return chatsOf(channel({ title: 'Нова назва' }))
    })
    respondWith('messages.getDialogs', dialogs([channel()]))
    await expect(telegram.getChat(markedId(5))).resolves.toMatchObject({ title: 'Нова назва' })
    expect(requests.map((request) => request._)).toContain('messages.getDialogs')
  })

  test('is null when the account is not there any more', async () => {
    const { respondWith, telegram } = setup()
    respondWith('channels.getChannels', () => {
      throw rpcError(400, 'CHANNEL_INVALID')
    })
    respondWith('messages.getDialogs', dialogs([]))
    await expect(telegram.getChat(markedId(5))).resolves.toBeNull()
  })

  test('is null when the account has left it', async () => {
    const { respondWith, telegram } = setup()
    respondWith('messages.getChats', () => chatsOf(basicGroup({ left: true })))
    await expect(telegram.getChat(-9)).resolves.toBeNull()
  })

  test('a basic group that got topics is followed to its new id', async () => {
    const { respondWith, telegram } = setup()
    const migratedTo: tl.RawInputChannel = {
      _: 'inputChannel',
      channelId: 5,
      accessHash: Long.fromNumber(77),
    }
    respondWith('messages.getChats', () => chatsOf(basicGroup({ deactivated: true, migratedTo })))
    respondWith('channels.getChannels', ({ id: [input] }) => {
      const isKnown = input?._ === 'inputChannel' && input.accessHash.eq(77)
      if (!isKnown) throw rpcError(400, 'CHANNEL_INVALID')
      return chatsOf(channel())
    })
    respondWith('messages.getDialogs', dialogs([channel()]))
    await expect(telegram.getChat(-9)).resolves.toMatchObject({ id: markedId(5), hasTopics: true })
  })
})
