import { expect, test, vi } from 'vitest'
import { isHeld, whenFree } from './held-files'

const refusal = (code: string) => Object.assign(new Error(code), { code })
const failing = (times: number, code: string) => {
  const change = vi.fn(() => Promise.resolve('done'))
  for (let time = 0; time < times; time += 1) change.mockRejectedValueOnce(refusal(code))
  return change
}
const wait = () => Promise.resolve()

test.each(['EBUSY', 'EPERM', 'EACCES', 'ENOTEMPTY'])(
  'a short hold with %s is waited out on Windows',
  async (code) => {
    const change = failing(6, code)
    await expect(whenFree(change, { platform: 'win32', wait })).resolves.toBe('done')
    expect(change).toHaveBeenCalledTimes(7)
  },
)

test('a long one ends with the error itself', async () => {
  const waits: number[] = []
  const change = failing(100, 'EBUSY')
  const result = whenFree(change, { platform: 'win32', wait: (ms) => (waits.push(ms), wait()) })
  await expect(result).rejects.toThrow('EBUSY')
  expect(waits.reduce((sum, ms) => sum + ms)).toBeLessThan(2000)
})

test('another error, and any error on a Mac, comes at once', async () => {
  for (const [platform, code] of [
    ['win32', 'ENOENT'],
    ['win32', 'ENOSPC'],
    ['darwin', 'EPERM'],
  ] as const) {
    const change = failing(1, code)
    await expect(whenFree(change, { platform, wait })).rejects.toThrow(code)
    expect(change).toHaveBeenCalledOnce()
    expect(isHeld(refusal(code), platform)).toBe(false)
  }
})
