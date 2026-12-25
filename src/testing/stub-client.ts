import { BaseTelegramClient, MemoryStorage, TelegramClient, tl } from '@mtcute/node'
import { onTestFinished } from 'vitest'

type Method = tl.RpcMethod['_']
type Request<M extends Method> = tl.FindByName<tl.RpcMethod, M>
type Result = tl.TlObject | tl.TlObject[] | Promise<never>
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
  const answer: typeof server.call = async (request, params) => {
    requests.push(request)
    const respond = answers.get(request._)
    if (!respond) throw new Error(`Unexpected request ${request._}`)
    const result = await untilAborted(respond(request), params?.abortSignal)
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

/** As the real library, which gives up a request without an answer only when it is told to. */
async function untilAborted<T>(result: T, signal?: AbortSignal): Promise<Awaited<T>> {
  signal?.throwIfAborted()
  const aborted = Promise.withResolvers<never>()
  const abort = () => aborted.reject(signal?.reason as Error)
  signal?.addEventListener('abort', abort)
  try {
    return await Promise.race([result, aborted.promise])
  } finally {
    signal?.removeEventListener('abort', abort)
  }
}

/** A refusal of the server, as the library reports it. */
export function rpcError(errorCode: number, errorMessage: string): Error {
  return tl.RpcError.fromTl({ errorCode, errorMessage })
}
