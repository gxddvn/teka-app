import { expect, test } from 'vitest'
import { windowLook } from './window-look'

test('on a Mac nothing depends on the screen', () => {
  const look = windowLook('mac', { width: 700, height: 400 })
  expect(look).toEqual({
    width: 1080,
    height: 740,
    minWidth: 800,
    minHeight: 560,
    titleBarStyle: 'hiddenInset',
  })
})

test.each([
  ['a big screen', { width: 2560, height: 1392 }, { width: 1080, height: 740, minHeight: 560 }],
  ['1920 × 1080 at 150 %', { width: 1280, height: 672 }, { width: 1080, height: 672 }],
  [
    '1920 × 1080 at 200 %',
    { width: 960, height: 492 },
    { width: 960, height: 492, minHeight: 492 },
  ],
])('on Windows the window fits %s', (_name, room, expected) => {
  expect(windowLook('windows', room)).toMatchObject(expected)
})
