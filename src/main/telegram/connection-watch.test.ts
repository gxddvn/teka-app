import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { stubClient } from '../../testing/stub-client'
import { ConnectionWatch } from './connection-watch'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

function setup() {
  const { client, server } = stubClient()
  const watch = new ConnectionWatch(client)
  const changes: boolean[] = []
  const unsubscribe = watch.subscribe((isLost) => changes.push(isLost))
  return {
    watch,
    changes,
    unsubscribe,
    emit: server.onConnectionState.emit.bind(server.onConnectionState),
  }
}

test('a short break is not a lost connection', () => {
  const { watch, changes, emit } = setup()
  emit('connecting')
  vi.advanceTimersByTime(9000)
  emit('connected')
  vi.advanceTimersByTime(60_000)
  expect(watch.isLost).toBe(false)
  expect(changes).toEqual([])
})

test('a long break is told once, however often the library tries again', () => {
  const { watch, changes, emit } = setup()
  for (let count = 0; count < 5; count += 1) {
    emit(count % 2 ? 'offline' : 'connecting')
    vi.advanceTimersByTime(4000)
  }
  expect(watch.isLost).toBe(true)
  expect(changes).toEqual([true])
  emit('connected')
  expect(watch.isLost).toBe(false)
  expect(changes).toEqual([true, false])
})

test('nothing is told after the end of the subscription', () => {
  const { changes, unsubscribe, emit } = setup()
  unsubscribe()
  emit('offline')
  vi.advanceTimersByTime(60_000)
  expect(changes).toEqual([])
})
