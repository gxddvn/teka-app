import { describe, expect, test } from 'vitest'
import { TEXTS } from '.'
import { en } from './en'
import { uk } from './uk'

/** Every text of a language by its place, such as `home.title`. */
function read(texts: object, args: Record<string, unknown[]>, place = ''): Map<string, string> {
  const found = new Map<string, string>()
  for (const [key, value] of Object.entries(texts) as [string, unknown][]) {
    const name = place ? `${place}.${key}` : key
    if (typeof value === 'string') found.set(name, value)
    else if (typeof value === 'function') {
      const text = value as (...args: unknown[]) => string
      found.set(name, text(...(args[name] ?? [2, 3, 4])))
    } else for (const [inner, text] of read(value as object, args, name)) found.set(inner, text)
  }
  return found
}

/** What the texts take that is not just a few numbers or words. */
const ARGS: Record<string, unknown[]> = {
  'home.waiting': [{ archives: 2, folders: 3, files: 4 }],
  'noSpace.text': [{ need: 9, free: 2, cloudSize: 3 }],
  'moving.pace': [{ bytesPerSecond: 7, secondsLeft: 500 }],
  'inTopic.parts': [{ name: 'a.mov', size: 5, parts: 3 }],
}

const inUkrainian = read(uk, ARGS)
const inEnglish = read(en, ARGS)

/** The compiler does not see these: it only checks that every text is there. */
describe('both languages', () => {
  test('have the same texts, and none of them is empty or broken', () => {
    expect([...inEnglish.keys()].sort()).toEqual([...inUkrainian.keys()].sort())
    expect(inEnglish.size).toBeGreaterThan(200)
    for (const [place, text] of [...inUkrainian, ...inEnglish]) {
      expect(text.trim(), place).not.toBe('')
      expect(text, place).not.toMatch(/undefined|NaN|\[object/)
    }
  })

  test('nothing is left in the other language', () => {
    for (const [place, text] of inEnglish) expect(text, place).not.toMatch(/\p{Script=Cyrillic}/u)
    // Names of what is outside of Teka stay as they are; everything else has a letter to look at.
    const names = ['appName', 'version', 'account.signedInAs', 'account.key.id', 'account.key.hash']
    for (const [place, text] of inUkrainian) {
      if (names.includes(place) || !/\p{Letter}/u.test(text)) continue
      expect(text, place).toMatch(/\p{Script=Cyrillic}/u)
    }
  })

  test('say the same: numbers, folders and names do not get lost in translation', () => {
    const facts = (text = '') =>
      (text.match(/\d+|_done|_temp|iCloud|ZIP|QR|api_\w+|Finder|Keychain/g) ?? []).sort()
    for (const [place, text] of inUkrainian) {
      expect(facts(inEnglish.get(place)), place).toEqual(facts(text))
    }
  })

  test('the buttons that a text tells to press are on the screen', () => {
    const pressed = [
      ['plan.emptyHint', 'home.start'],
      ['plan.nothingNew', 'plan.start'],
      ['plan.closedTopic', 'plan.checkAgain'],
      ['notification.planHint', 'plan.start'],
      ['home.remembers', 'home.start'],
      ['moving.pausing', 'moving.resume'],
      ['moving.closing.detail', 'home.goOn'],
      ['moving.cancelling.detail', 'home.goOn'],
      ['finished.changed', 'home.start'],
      ['finished.stays.changed', 'home.start'],
      ['chat.obstacles.topics-off', 'chat.checkAgain'],
      ['finished.stops.topics-off', 'finished.goOn'],
      ['account.signIn.trust.1', 'account.signOut'],
    ] as const
    for (const texts of [inUkrainian, inEnglish]) {
      for (const [place, button] of pressed) {
        const [open, close] = texts === inEnglish ? '“”' : '«»'
        expect(texts.get(place), place).toContain(`${open}${texts.get(button)}${close}`)
      }
    }
  })
})

test('English counts in its own way', () => {
  expect(en.plan.files(1)).toBe('1 file')
  expect(en.plan.files(0)).toBe('0 files')
  expect(en.plan.files(21)).toBe('21 files')
  expect(en.home.waiting({ archives: 0, folders: 1, files: 0 })).toBe('1 folder is waiting')
  expect(en.home.waiting({ archives: 2, folders: 1, files: 5 })).toBe(
    '2 archives, 1 folder and 5 files are waiting',
  )
  expect(en.home.unfinishedFiles(3, 4)).toBe('1 file left to send, 3 already in Telegram')
  expect(en.plan.inTopics(1, 1, 2_100_000_000)).toBe('file in 1 topic, 2.1 GB')
})

test('Ukrainian counts in its own way', () => {
  expect(uk.plan.files(1)).toBe('1 файл')
  expect(uk.plan.files(2)).toBe('2 файли')
  expect(uk.plan.files(11)).toBe('11 файлів')
  expect(uk.plan.files(21)).toBe('21 файл')
  expect(uk.plan.files(112)).toBe('112 файлів')
  expect(uk.home.waiting({ archives: 2, folders: 1, files: 5 })).toBe(
    '2 архіви, 1 папка й 5 файлів чекають',
  )
})

test('every language calls itself by its own name', () => {
  expect(Object.values(TEXTS).map(({ languageName }) => languageName)).toEqual([
    'Українська',
    'English',
  ])
})
