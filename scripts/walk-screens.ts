/**
 * Walks through the whole app, from the first launch to the report, and takes a picture of every
 * screen in both languages. Telegram is a made-up one, and nothing comes to the screen:
 *   node scripts/walk-screens.ts <folder for the pictures> [packed program]
 * Without a program it is the one of `pnpm dev`. A packed one has to be built with the demo in it:
 *   TEKA_PACKED_DEMO=1 pnpm build
 * Fails when a step does not come, so it is a check of the real app on every system too.
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { quartersBmp } from '../src/testing/picture.ts'
import { buildZip, UTF8_FLAG } from '../src/testing/zip-builder.ts'

const PORT = 9777
const PATIENCE_MS = 60_000
/** For one answer of the app: without an end the walk would stand still and say nothing. */
const ANSWER_MS = 20_000
const ROOT = resolve(import.meta.dirname, '..')
const out = resolve(process.argv[2] ?? 'release/screens')
const program = process.argv[3]

const base = await mkdtemp(join(tmpdir(), 'teka-walk-'))
const data = join(base, 'data')
const folder = join(base, 'Сімейний архів')

const apps: ChildProcess[] = []
let output = ''
const start = performance.now()
/** The last words before a failure tell where it was. */
const tell = (what: string) =>
  console.log(`${((performance.now() - start) / 1000).toFixed(1)} s: ${what}`)

async function inTime<T>(what: string, answer: Promise<T>): Promise<T> {
  const isLate = new AbortController()
  const late = sleep(ANSWER_MS, null, { signal: isLate.signal }).then(() => {
    throw new Error(`No answer: ${what}`)
  })
  try {
    return await Promise.race([answer, late])
  } finally {
    late.catch(() => undefined)
    isLate.abort()
  }
}

interface Page {
  evaluate: <T>(code: string) => Promise<T>
  send: (method: string, params?: object) => Promise<Record<string, unknown>>
  close: () => Promise<void>
}

async function openApp(): Promise<Page> {
  const ownData = `--user-data-dir=${data}`
  const [command, args] = program
    ? [resolve(program), [`--remote-debugging-port=${PORT}`, ownData]]
    : [
        process.execPath,
        [
          join(ROOT, 'node_modules/electron-vite/bin/electron-vite.js'),
          ...['dev', '--remoteDebuggingPort', String(PORT), '--', ownData],
        ],
      ]
  const env = { ...process.env, TEKA_HIDDEN: '1' }
  const app = spawn(command, args, { cwd: ROOT, env })
  apps.push(app)
  for (const stream of [app.stdout, app.stderr]) {
    stream.on('data', (chunk: Buffer) => (output += chunk.toString()))
  }
  const isOver = new Promise<void>((done) => app.once('exit', () => done()))
  const target = await until('the window', async () => {
    const answer = await fetch(`http://127.0.0.1:${PORT}/json/list`).catch(() => null)
    const targets = ((await answer?.json()) ?? []) as {
      type: string
      webSocketDebuggerUrl: string
    }[]
    return targets.find(({ type }) => type === 'page')
  })
  tell('the app has opened')
  const socket = new WebSocket(target.webSocketDebuggerUrl)
  await inTime(
    'the port',
    new Promise((done) => socket.addEventListener('open', done, { once: true })),
  )
  let last = 0
  const ask: Page['send'] = (method, params = {}) =>
    new Promise((done, fail) => {
      const id = ++last
      const listen = ({ data: text }: MessageEvent) => {
        const answer = JSON.parse(String(text)) as {
          id?: number
          result: Record<string, unknown>
          error?: { message: string }
        }
        if (answer.id !== id) return
        socket.removeEventListener('message', listen)
        if (answer.error) fail(new Error(answer.error.message))
        else done(answer.result)
      }
      socket.addEventListener('message', listen)
      socket.send(JSON.stringify({ id, method, params }))
    })
  const send: Page['send'] = (method, params) => inTime(method, ask(method, params))
  const evaluate: Page['evaluate'] = async <T>(code: string) => {
    const answer = await send('Runtime.evaluate', {
      expression: code,
      awaitPromise: true,
      returnByValue: true,
    })
    if (answer['exceptionDetails']) throw new Error(JSON.stringify(answer['exceptionDetails']))
    return (answer['result'] as { value: T }).value
  }
  const close = async () => {
    ask('Browser.close').catch(() => undefined)
    await inTime('the end of the app', isOver)
    tell('the app has closed')
  }
  return { evaluate, send, close }
}

async function until<T>(
  what: string,
  look: () => Promise<T | null | undefined | false>,
): Promise<T> {
  const end = Date.now() + PATIENCE_MS
  for (;;) {
    const found = await look()
    if (found) return found
    if (Date.now() > end) throw new Error(`It took too long: ${what}`)
    await sleep(100)
  }
}

const has = (page: Page, selector: string) =>
  until(selector, () =>
    page.evaluate<boolean>(`!!document.querySelector(${JSON.stringify(selector)})`),
  )
const click = (page: Page, selector: string) =>
  page.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`)
const heading = (page: Page) =>
  page.evaluate<string>(`document.querySelector('h1')?.textContent ?? ''`)

async function type(page: Page, index: number, text: string): Promise<void> {
  await page.evaluate(`document.querySelectorAll('input:not(.hidden)')[${index}].focus()`)
  await page.send('Input.insertText', { text })
}

/** Presses the main button and waits until another screen comes. */
async function goOn(page: Page): Promise<void> {
  await has(page, 'button.go:not(:disabled)')
  const before = await heading(page)
  await click(page, 'button.go:not(:disabled)')
  await until(`another screen after «${before}»`, async () => (await heading(page)) !== before)
}

/** Where the buttons of the window stand, and whether the switch of the language is clear of them. */
const roomOf = (page: Page) =>
  page.evaluate<Record<string, number | string>>(`(() => {
    const free = navigator.windowControlsOverlay?.getTitlebarAreaRect()
    const { left, right } = document.querySelector('.language').getBoundingClientRect()
    return { system: window.teka.system, width: innerWidth, height: innerHeight, scale: devicePixelRatio,
      freeFrom: free?.left ?? -1, freeTo: free?.right ?? -1, stripHeight: free?.height ?? -1,
      languageFrom: Math.round(left), languageTo: Math.round(right) }
  })()`)

const seen: { name: string; title: string; words: string }[] = []

async function shoot(page: Page, name: string): Promise<void> {
  for (const language of ['en', 'uk']) {
    await click(page, `.language button[lang=${language}]`)
    await until(language, () => page.evaluate(`document.documentElement.lang === '${language}'`))
    await page.evaluate('document.fonts.ready.then(() => null)')
    await sleep(150)
    const picture = await page.send('Page.captureScreenshot', { format: 'webp', quality: 80 })
    await writeFile(
      join(out, `${name}-${language}.webp`),
      Buffer.from(String(picture['data']), 'base64'),
    )
    const words = await page.evaluate<string>('document.body.innerText')
    seen.push({ name: `${name}-${language}`, title: await heading(page), words })
    tell(`${name}-${language}`)
  }
}

async function makeFolder(): Promise<void> {
  const text = (name: string, content: string) => ({ name, data: content, flags: UTF8_FLAG })
  const files: Record<string, string | Uint8Array> = {
    'Дача 2020/море.bmp': quartersBmp(1600, 1200),
    'Дача 2020/Літо/нотатки.txt': 'Нотатки',
    'Дача 2020/Літо/відео.bin': Buffer.alloc(12_000_000, 7),
    'лист.txt': 'Лист',
    'Архів.zip': buildZip([text('Ранок: 10:30?.txt', 'ранок'), text('День/nul.txt', 'день')]),
  }
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(folder, path)), { recursive: true })
    await writeFile(join(folder, path), content)
  }
  const samples = join(ROOT, 'src/testing/fixtures')
  await copyFile(join(samples, 'turned-wide-colours.heic'), join(folder, 'Дача 2020/IMG_1.HEIC'))
  await copyFile(join(samples, 'four-colours.mp4'), join(folder, 'Дача 2020/відео #1 100%.mp4'))
}

try {
  await mkdir(out, { recursive: true })
  await mkdir(data, { recursive: true })
  await makeFolder()
  const settings = { lastFolder: folder, lastChatId: -1001, language: 'uk' }
  await writeFile(join(data, 'settings.json'), JSON.stringify(settings))

  const page = await openApp()
  await has(page, 'form')
  await shoot(page, '1-key')
  const room = await roomOf(page)
  // Made-up values: the made-up Telegram takes any.
  await type(page, 0, '12345')
  await type(page, 1, '0123456789abcdef0123456789abcdef')
  await goOn(page)
  await shoot(page, '2-sign-in')
  await has(page, 'input[type=password]')
  await shoot(page, '3-password')
  await type(page, 0, '1234')
  await goOn(page)
  await has(page, 'button.go:not(:disabled)')
  await shoot(page, '4-start')
  await goOn(page)
  await has(page, 'button.go:not(:disabled)')
  await shoot(page, '5-plan')
  await goOn(page)
  await shoot(page, '6-moving')
  const moving = await heading(page)
  await until('the report', async () => (await heading(page)) !== moving)
  await shoot(page, '7-report')
  await page.close()

  const left = (await readdir(folder)).filter((name) => !name.startsWith('.'))
  const done = await readdir(join(folder, '_done'))
  if (!output.includes('hidden: window')) throw new Error('The window was not hidden')

  const [, thumbnailSize = '0'] =
    /"thumbnailSize":(\d+)/.exec(await readFile(join(data, 'telegram.json'), 'utf8')) ?? []
  if (Number(thumbnailSize) < 500) throw new Error('The video has gone without a picture')

  // The sign-in is encrypted and outlives the app.
  for (const name of ['telegram-key.bin', 'telegram-session.bin']) {
    const file = await readFile(join(data, name))
    if (/fake-session|0123456789abcdef/.test(file.toString('latin1')))
      throw new Error(`${name} is open`)
  }
  const second = await openApp()
  await until('the start without a sign-in', () =>
    second.evaluate(`!!document.querySelector('.glass') && !document.querySelector('form')`),
  )
  await sleep(500)
  await shoot(second, '8-next-launch')
  await second.close()

  const log = join(data, 'logs/teka.log')
  const story = existsSync(log) ? await readFile(log, 'utf8') : 'no log'
  if (!/sent: 8, failed: 0,.* without preview: 0,/.test(story)) {
    throw new Error(`Not everything has gone through:\n${story}`)
  }
  await writeFile(
    join(out, 'words.json'),
    JSON.stringify({ room, left, done, seen, story }, null, 2),
  )
  console.log(
    JSON.stringify(
      { room, left, done, titles: seen.map(({ name, title }) => `${name}: ${title}`) },
      null,
      2,
    ),
  )
} catch (error) {
  const log = await readFile(join(data, 'logs/teka.log'), 'utf8').catch(() => 'no log')
  console.log(`What the app has said:\n${output}\nIts log:\n${log}`)
  throw error
} finally {
  for (const app of apps) app.kill()
  await rm(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
}
process.exit(0)
