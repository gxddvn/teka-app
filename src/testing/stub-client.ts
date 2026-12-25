import { BaseTelegramClient, MemoryStorage, TelegramClient, tl } from '@mtcute/node'
import { onTestFinished } from 'vitest'

type Method = tl.RpcMethod['_']
type Request<M extends Method> = tl.FindByName<tl.RpcMethod, M>
type Result = tl.TlObject | tl.TlObject[]
type Answer = (request: tl.RpcMethod) => Result

/** The real library without the network: a test answers every request by itself. */
export function stubClient() {
  const answers = new Map<Method, Answer>()
  const requests: tl.RpcMethod[] = []
  const server = new BaseTelegramClient({
    apiId: 1,
    apiHash: 'x',
    storage: new MemoryStorage(),
    logLevel: 0,
    updates: false,
  })
  const answer = async (request: tl.RpcMethod): Promise<unknown> => {
    requests.push(request)
    const respond = answers.get(request._)
    if (!respond) throw new Error(`Unexpected request ${request._}`)
    const result = respond(request)
    await server.storage.peers.updatePeersFrom(result)
    return result
  }
  server.call = answer
  const client = new TelegramClient({ client: server, disableUpdates: true })
  onTestFinished(() => client.destroy())

  return {
    client,
    server,
    /** All requests in order. */
    requests,
    respondWith: <M extends Method>(method: M, respond: (request: Request<M>) => Result) =>
      void answers.set(method, respond as Answer),
  }
}

/** A refusal of the server, as the library reports it. */
export function rpcError(errorCode: number, errorMessage: string): Error {
  return tl.RpcError.fromTl({ errorCode, errorMessage })
}
