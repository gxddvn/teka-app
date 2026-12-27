import { expect, test, vi } from 'vitest'
import { CloseGuard } from './close-guard'

function setup({ isIdle = false, isMoving = true, answer = true } = {}) {
  const order: string[] = []
  const deps = {
    isIdle: () => isIdle,
    isMoving: () => isMoving,
    confirm: vi.fn(() => Promise.resolve(answer)),
    stop: () => Promise.resolve(void order.push('stop')),
    quit: () => void order.push('quit'),
  }
  const guard = new CloseGuard({ ...deps, stop: () => deps.stop(), stopTimeoutMs: 20 })
  const event = { preventDefault: vi.fn() }
  const close = () => guard.onClose(event, { destroy: () => void order.push('destroy') })
  return { guard, deps, event, close, order }
}

test('when nothing goes on the window closes as usual', async () => {
  const { close, event, deps } = setup({ isIdle: true, isMoving: false })
  await close()
  expect(event.preventDefault).not.toHaveBeenCalled()
  expect(deps.confirm).not.toHaveBeenCalled()
})

test('unpacked files are cleared up without a question', async () => {
  const { close, deps, order } = setup({ isMoving: false })
  await close()
  expect(deps.confirm).not.toHaveBeenCalled()
  expect(order).toEqual(['stop', 'destroy'])
})

test('during an upload it stays open when the owner changes their mind', async () => {
  const { close, event, order } = setup({ answer: false })
  await close()
  expect(event.preventDefault).toHaveBeenCalledOnce()
  expect(order).toEqual([])
})

test('after a yes the upload is stopped first', async () => {
  const { close, order } = setup()
  await close()
  expect(order).toEqual(['stop', 'destroy'])
})

test('quitting goes on after a yes and is forgotten after a no', async () => {
  const yes = setup()
  yes.guard.beforeQuit()
  await yes.close()
  expect(yes.order).toEqual(['stop', 'destroy', 'quit'])

  const no = setup({ answer: false })
  no.guard.beforeQuit()
  await no.close()
  no.deps.confirm.mockResolvedValue(true)
  await no.close()
  expect(no.order).toEqual(['stop', 'destroy'])
})

test('an upload that does not stop cannot keep the window open', async () => {
  const { close, deps, order } = setup()
  deps.stop = () => new Promise(() => undefined)
  await close()
  expect(order).toEqual(['destroy'])
})

test('the question is asked once, however many times the button is pressed', async () => {
  const { close, deps, order } = setup()
  await Promise.all([close(), close()])
  expect(deps.confirm).toHaveBeenCalledOnce()
  expect(order).toEqual(['stop', 'destroy'])
})
