import { describe, expect, test } from 'vitest'
import { partsHint, TEXTS } from '.'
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
  'inTopic.partsOfFirstVersion': [{ name: 'a.mov', size: 5, parts: 3 }],
}

/** The compiler does not see these: it only checks that every text is there. */
describe.each(['mac', 'windows'] as const)('both languages on %s', (system) => {
  const inUkrainian = read(TEXTS[system].uk, ARGS)
  const inEnglish = read(TEXTS[system].en, ARGS)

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
      (
        text.match(/\d+|_done|_temp|iCloud|ZIP|QR|api_\w+|Finder|Keychain|Windows|Mac/g) ?? []
      ).sort()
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

test('on Windows nothing is said about a Mac, except for what was made on one', () => {
  const names = /Mac|Finder|Keychain|Терм[іi]нал|Terminal|System Settings|Системні параметри|iCloud/
  const allowed = [
    'inTopic.parts',
    'inTopic.partsOfFirstVersion',
    'plan.warningReasons.zip-overflow',
  ]
  for (const texts of Object.values(TEXTS.windows)) {
    const found = [...read(texts, ARGS)].filter(([, text]) => names.test(text))
    expect(found.map(([place]) => place).sort()).toEqual(allowed)
  }
  // One file has words of its own.
  for (const texts of Object.values(TEXTS.windows)) {
    expect(texts.plan.inCloud(1, 5)).not.toMatch(names)
    expect(texts.noSpace.text({ need: 9, free: 2, cloudSize: 0 })).not.toMatch(names)
  }
})

/** Letter by letter what 1.0.0 has sent. Teka may still find it in a group. */
const HINTS_OF_FIRST_VERSION = [
  `🧩 Сім'я.mov
5 ГБ, 3 частини. Telegram не приймає такий великий файл цілим.

Як зібрати його на Mac:
1. Завантажте всі частини в одну папку.
2. Відкрийте «Термінал», напишіть «cd» і пробіл, перетягніть туди цю папку й натисніть Enter.
3. Вставте цей рядок і натисніть Enter:
cat 'Сім'\\''я.mov'.[0-9][0-9][0-9] > 'Сім'\\''я.mov'`,
  `🧩 Сім'я.mov
5 GB, 3 parts. Telegram does not accept such a big file as a whole.

How to put it together on a Mac:
1. Download all the parts into one folder.
2. Open Terminal, type “cd” and a space, drag that folder there and press Enter.
3. Paste this line and press Enter:
cat 'Сім'\\''я.mov'.[0-9][0-9][0-9] > 'Сім'\\''я.mov'`,
]

test('the hint above the parts is known in both languages, also as 1.0.0 has sent it', () => {
  const file = { name: "Сім'я.mov", size: 5e9, parts: 3 }
  const { text, variants } = partsHint('uk', file)
  expect(variants).toEqual(expect.arrayContaining([...HINTS_OF_FIRST_VERSION, text]))
  expect(variants).toContain(partsHint('en', file).text)
  expect(new Set(variants).size).toBe(4)
})

test('the longest name still leaves room for the hint in one message', () => {
  for (const language of ['uk', 'en'] as const) {
    const file = { name: `${"'".repeat(251)}.mov`, size: 5e9, parts: 3 }
    expect(partsHint(language, file).text.length).toBeLessThan(4096)
  }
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
  expect(Object.values(TEXTS.mac).map(({ languageName }) => languageName)).toEqual([
    'Українська',
    'English',
  ])
})
