import { describe, expect, test } from 'vitest'
import { folderName, layOutFiles, PART_NAME, WINDOWS } from './unpack-layout'

const listed = (paths: string[]) =>
  paths.map((path) => ({ path: path.split('/'), size: 1, modifiedAt: 0, crc32: 0 }))
const place = (...paths: string[]) => layOutFiles(listed(paths), '/root/_temp/x')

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

describe('on Windows', () => {
  const BASE = 'C:\\Users\\me\\Архів\\_temp\\x'
  const onWindows = (...paths: string[]) => layOutFiles(listed(paths), BASE, WINDOWS)

  test('ordinary names stay as they are', () => {
    const names = ['Фото/2020/а.jpg', '.hidden', 'console.txt', 'com.txt', 'COM10', 'а.б.в', ' а']
    expect(onWindows(...names)).toEqual(names)
  })

  test.each([
    ['10:30?.txt', '10_30_.txt'],
    ['<a>|"b"*.jpg', '_a___b__.jpg'],
    ['а\tб.txt', 'а_б.txt'],
    ['Дача./а.txt', 'Дача_/а.txt'],
    ['Дача /а.txt', 'Дача_/а.txt'],
    ['а...', 'а.._'],
    ['CON', '_CON'],
    ['nul.txt', '_nul.txt'],
    ['Aux .tar.gz', '_Aux .tar.gz'],
    ['com1/lpt¹.jpg', '_com1/_lpt¹.jpg'],
  ])('%j gets a name that the disk can take', (path, expected) => {
    expect(onWindows(path)).toEqual([expected])
  })

  test('names that have become the same do not replace each other', () => {
    expect(onWindows('а?.txt', 'а:.txt', 'а_.txt', 'nul', '_nul')).toEqual([
      'а_.txt',
      'а_ (2).txt',
      'а_ (3).txt',
      '_nul',
      '_nul (2)',
    ])
  })

  test('no path is longer than what Explorer opens', () => {
    const deep = Array.from({ length: 5 }, () => 'ї'.repeat(50)).join('/')
    const places = onWindows(
      '1.jpg',
      `${deep}/a.jpg`,
      `${'ї'.repeat(190)}.jpg`,
      `б/${'ї'.repeat(300)}`,
    )
    expect(places.map((path) => path.length + BASE.length < 259)).not.toContain(false)
    expect(places.slice(0, 2)).toEqual(['1.jpg', '2.jpg'])
  })

  test('the folder of an archive leaves room for its files', () => {
    expect(folderName('Дача 2020', WINDOWS)).toBe('Дача 2020')
    expect(folderName('Що це?.', WINDOWS)).toBe('Що це__')
    expect(folderName('ї'.repeat(200), WINDOWS)).toHaveLength(60)
  })
})
