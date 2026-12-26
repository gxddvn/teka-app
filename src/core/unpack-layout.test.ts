import { expect, test } from 'vitest'
import { layOutFiles, PART_NAME } from './unpack-layout'

const place = (...paths: string[]) =>
  layOutFiles(
    paths.map((path) => ({ path: path.split('/'), size: 1, modifiedAt: 0, crc32: 0 })),
    '/root/_temp/x',
  )

test('ordinary names stay as they are', () => {
  const names = ['Фото/2020/а.jpg', 'Фото/б.jpg', '.hidden', 'без розширення']
  expect(place(...names)).toEqual(names)
})

test.each([
  [
    ['Фото/a.jpg', 'Фото/a.jpg'],
    ['Фото/a.jpg', 'Фото/a (2).jpg'],
  ],
  [
    ['Фото.JPG', 'фото.jpg', 'ФОТО.jpg'],
    ['Фото.JPG', 'фото (2).jpg', 'ФОТО (3).jpg'],
  ],
  [
    ['Straße', 'STRASSE'],
    ['Straße', 'STRASSE (2)'],
  ],
  [
    ['й', 'й'.normalize('NFD')],
    ['й', `${'й'.normalize('NFD')} (2)`],
  ],
  [
    ['а (2).txt', 'а.txt', 'а.txt'],
    ['а (2).txt', 'а.txt', 'а (3).txt'],
  ],
])('names that the disk would mix up get different ones: %j', (paths, expected) => {
  expect(place(...paths)).toEqual(expected)
})

test('a file never takes the place of a folder', () => {
  expect(place('фото', 'Фото/a.jpg')).toEqual(['фото (2)', 'Фото/a.jpg'])
})

test('the place of the file that is being unpacked is never given away', () => {
  expect(place(PART_NAME)).toEqual([`${PART_NAME} (2)`])
})

test('long names are cut but keep the extension', () => {
  const [name = ''] = place(`${'ї'.repeat(300)}.jpg`)
  expect(name).toHaveLength(200)
  expect(name.endsWith('ї….jpg')).toBe(true)
})

test('a file that lies too deep for the disk gets a short place', () => {
  const deep = Array.from({ length: 9 }, () => 'ї'.repeat(100)).join('/')
  expect(place('1.jpg', `${deep}/a.jpg`, `${deep}/b.heic`)).toEqual(['1.jpg', '2.jpg', '3.heic'])
})
