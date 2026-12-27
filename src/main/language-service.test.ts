import { join } from 'node:path'
import { expect, test, vi } from 'vitest'
import { memoryLog } from '../testing/memory-log'
import { makeTempDir, writeTree } from '../testing/temp-dir'
import { en } from '../shared/texts/en'
import { uk } from '../shared/texts/uk'
import { LanguageService } from './language-service'
import { SettingsStore } from './settings'

/** `saved` is what the earlier launches have left in the settings; null for no file. */
async function setup(saved: string | null, systemLanguages: string[] = ['en-UA', 'uk-UA']) {
  const dir = await makeTempDir()
  if (saved !== null) await writeTree(dir, { 'settings.json': saved })
  const settings = new SettingsStore(join(dir, 'settings.json'))
  const onChange = vi.fn()
  const log = memoryLog()
  const launch = (isSetUp: boolean, languages = systemLanguages) =>
    new LanguageService({
      system: 'mac',
      settings,
      isSetUp: () => isSetUp,
      systemLanguages: () => languages,
      onChange,
      log,
    })
  return { settings, onChange, log, launch }
}

test('Teka that was set up before there was a choice stays Ukrainian on an English Mac', async () => {
  const { settings, launch, onChange } = await setup('{"lastFolder": "/a", "lastChatId": -5}')
  const language = launch(true)
  await language.start()
  await expect(language.current()).resolves.toBe('uk')
  expect(onChange).toHaveBeenCalledExactlyOnceWith(uk)
  await expect(settings.read()).resolves.toEqual({
    lastFolder: '/a',
    lastChatId: -5,
    language: 'uk',
  })
})

test.each([
  [['uk-UA', 'en-US'], 'uk'],
  [['uk'], 'uk'],
  [['en-GB', 'uk-UA'], 'en'],
  [['pl-PL', 'uk-UA'], 'en'],
  [[], 'en'],
])('the first launch on a Mac with %j is in %s', async (languages, expected) => {
  const { settings, launch } = await setup(null, languages)
  const language = launch(false)
  await language.start()
  await expect(language.current()).resolves.toBe(expected)
  await expect(settings.read()).resolves.toMatchObject({ language: expected })

  // The second launch finds the settings of the first one, and they are not «set up before».
  const next = launch(true, ['uk-UA'])
  await next.start()
  await expect(next.current()).resolves.toBe(expected)
})

test('the choice of the owner is there at once and in the next launches', async () => {
  const { launch, onChange } = await setup('{}')
  const language = launch(true)
  await language.start()
  expect(language.texts()).toBe(uk)
  await language.change('en')
  expect(language.texts()).toBe(en)
  expect(onChange).toHaveBeenLastCalledWith(en)

  const next = launch(true, ['uk-UA'])
  await next.start()
  await expect(next.current()).resolves.toBe('en')
})

test('the window that asks too early waits for the answer', async () => {
  const { launch } = await setup('{"language": "uk"}')
  const language = launch(true)
  void language.start()
  await expect(language.current()).resolves.toBe('uk')
})

test('a full disk does not take the language away', async () => {
  const { settings, launch, log } = await setup('{}')
  vi.spyOn(settings, 'update').mockRejectedValue(new Error('ENOSPC'))
  const language = launch(true)
  await language.start()
  await language.change('en')
  await expect(language.current()).resolves.toBe('en')
  expect(log.problems).toHaveLength(2)
})
