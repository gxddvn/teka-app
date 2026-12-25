import { expect, test } from 'vitest'
import { withOrientation } from '../testing/picture'
import { stripJpeg } from './jpeg'

const segment = (marker: number, text: string) =>
  Buffer.concat([Buffer.from([0xff, marker, 0, text.length + 2]), Buffer.from(text, 'latin1')])

const PROFILE = segment(0xe2, 'ICC_PROFILE')
const SCAN = Buffer.concat([segment(0xda, 'x'), Buffer.from([1, 2, 0xff, 0xe1, 3, 0xff, 0xd9])])
const PLAIN = Buffer.concat([Buffer.from([0xff, 0xd8]), PROFILE, SCAN])

test.each([true, false])(
  'reads the orientation and removes the note, little-endian: %s',
  (little) => {
    for (let orientation = 1; orientation <= 8; orientation += 1) {
      expect(stripJpeg(withOrientation(PLAIN, orientation, little))).toEqual({
        jpeg: PLAIN,
        orientation,
      })
    }
  },
)

test('removes the place and other notes, keeps the colours and the picture', () => {
  const noted = Buffer.concat([
    PLAIN.subarray(0, 2),
    segment(0xe1, 'http://ns.adobe.com/xap/1.0/ Lviv'),
    segment(0xed, 'Photoshop 3.0'),
    PLAIN.subarray(2),
  ])
  expect(stripJpeg(noted)).toEqual({ jpeg: PLAIN, orientation: 1 })
})

test('broken notes do not spoil the picture', () => {
  const broken = Buffer.concat([
    PLAIN.subarray(0, 2),
    segment(0xe1, 'Exif\0\0MM\0*\0\0\xff\xff'),
    PLAIN.subarray(2),
  ])
  expect(stripJpeg(broken)).toEqual({ jpeg: PLAIN, orientation: 1 })
})

test.each([Buffer.alloc(0), Buffer.from('not a picture'), Buffer.from([0xff, 0xd8, 0, 0, 0, 0])])(
  'says no to something else %#',
  (data) => {
    expect(stripJpeg(data)).toBeNull()
  },
)
