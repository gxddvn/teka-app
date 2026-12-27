import { expect, test, vi } from 'vitest'
import { Gate } from './gate'

const never = new AbortController().signal

test('an open gate lets through at once', async () => {
  await expect(new Gate().pass(never)).resolves.toBeUndefined()
})

test('a closed one holds until it is opened', async () => {
  const gate = new Gate()
  gate.close()
  gate.close()
  const passed = vi.fn()
  const passing = gate.pass(never).then(passed)
  await Promise.resolve()
  expect(passed).not.toHaveBeenCalled()
  gate.open()
  await passing
  await expect(gate.pass(never)).resolves.toBeUndefined()
})

test('a stop ends the waiting', async () => {
  const gate = new Gate()
  gate.close()
  const controller = new AbortController()
  const passing = gate.pass(controller.signal)
  controller.abort()
  await expect(passing).rejects.toThrow('aborted')
  await expect(gate.pass(controller.signal)).rejects.toThrow('aborted')
})
