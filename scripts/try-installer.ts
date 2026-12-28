/**
 * Installs, opens, updates and removes Teka on Windows as a user without the rights of an admin.
 * Only for a server that is thrown away after the check: it installs Teka for real.
 *   node scripts/try-installer.ts <Teka-….exe>
 */
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { promisify } from 'node:util'
import { runPowerShell } from '../src/main/powershell.ts'

if (process.platform !== 'win32' || !process.env['CI']) {
  throw new Error('Only for a Windows server of GitHub Actions')
}
const [setup = ''] = process.argv.slice(2).map((path) => resolve(path))
const { version } = JSON.parse(await readFile('package.json', 'utf8')) as { version: string }
const variable = (name: string) => process.env[name] ?? ''
const programs = join(variable('LOCALAPPDATA'), 'Programs')
const PORT = 9778

async function until<T>(what: string, look: () => Promise<T | false | undefined>): Promise<T> {
  const end = Date.now() + 90_000
  for (;;) {
    const found = await look()
    if (found) return found
    if (Date.now() > end) throw new Error(`It took too long: ${what}`)
    await sleep(500)
  }
}

function check(what: string, isTrue: boolean): void {
  if (!isTrue) throw new Error(`Not so: ${what}`)
  console.log(`+ ${what}`)
}

/** An admin works on the server, so the program is started with the rights of a usual user. */
const asUser = (command: string) =>
  promisify(execFile)('runas', ['/trustlevel:0x20000', command], {
    windowsVerbatimArguments: false,
  })

/** What Windows shows in the list of apps, for this user and for everybody. */
const listed = async (hive: 'HKCU' | 'HKLM') =>
  JSON.parse(
    await runPowerShell(
      `$found=@(Get-ItemProperty '${hive}:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*' |
        Where-Object DisplayName -like 'Teka*' |
        Select-Object DisplayName,DisplayVersion,Publisher,InstallLocation,QuietUninstallString)
      ConvertTo-Json -InputObject $found -Compress`,
    ),
  ) as Record<
    'DisplayName' | 'DisplayVersion' | 'Publisher' | 'InstallLocation' | 'QuietUninstallString',
    string | null
  >[]

/** The name by which Windows shows notifications of an app stands in its shortcut. */
const shortcuts = async () =>
  JSON.parse(
    await runPowerShell(
      `$shell=New-Object -ComObject Shell.Application
      $found=@(foreach($place in 'Desktop','Programs'){
        $folder=$shell.NameSpace([Environment]::GetFolderPath($place))
        $item=$folder.ParseName('Teka.lnk')
        if($item){[string]$item.ExtendedProperty('System.AppUserModel.ID')}})
      ConvertTo-Json -InputObject $found -Compress`,
    ),
  ) as string[]

async function open(program: string): Promise<string> {
  const data = await mkdtemp(join(tmpdir(), 'teka-installed-'))
  // With the same rights as the installer, or it could not close Teka for an update.
  const args = `--remote-debugging-port=${String(PORT)} "--user-data-dir=${data}"`
  await asUser(`cmd /c set TEKA_HIDDEN=1&& start "" "${program}" ${args}`)
  const page = await until('the window of the installed Teka', async () => {
    const answer = await fetch(`http://127.0.0.1:${String(PORT)}/json/list`).catch(() => null)
    const pages = ((await answer?.json()) ?? []) as { url: string; webSocketDebuggerUrl: string }[]
    return pages.find(({ url }) => url.includes('index.html'))
  })
  const socket = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((done) => {
    socket.addEventListener('open', done, { once: true })
  })
  const text = await until('the words in the window', async () => {
    const answer = new Promise<string>((done) => {
      socket.addEventListener('message', ({ data: letters }) => done(String(letters)), {
        once: true,
      })
    })
    // A window that has just opened may have no page in it yet.
    const params = { expression: "document.body?.innerText ?? ''", returnByValue: true }
    socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params }))
    const { result } = JSON.parse(await answer) as { result?: { result: { value?: string } } }
    const words = result?.result.value ?? ''
    return words.length > 100 && words
  })
  socket.close()
  return text
}

const isOpen = async () =>
  (await fetch(`http://127.0.0.1:${String(PORT)}/json/version`).catch(() => null)) !== null

// The rights are really taken away, or the rest would prove nothing.
const forbidden = join(variable('ProgramFiles'), 'teka-probe')
const allowed = join(tmpdir(), 'teka-probe')
await asUser(`cmd /c mkdir "${forbidden}" & mkdir "${allowed}"`)
await until('the folder that a user may make', () => Promise.resolve(existsSync(allowed)))
check('a usual user cannot write to Program Files', !existsSync(forbidden))

// What Teka keeps between launches. Nobody signs in here, so a file stands in for it.
const kept = join(variable('APPDATA'), 'Teka', 'telegram-session.bin')
await mkdir(join(variable('APPDATA'), 'Teka'), { recursive: true })
await writeFile(kept, 'the sign-in')

await asUser(`"${setup}" /S`)
const [app] = await until('the installation', async () => {
  const found = await listed('HKCU')
  return found.length > 0 && found
})
const folder = await until('the folder of Teka', async () => {
  const names = await readdir(programs).catch(() => [])
  const place = names
    .map((name) => join(programs, name))
    .find((path) => existsSync(join(path, 'Teka.exe')))
  return place
})
const program = join(folder, 'Teka.exe')
console.log(JSON.stringify({ app, folder }))
check(
  'Windows lists it by its name and version',
  app?.DisplayName === 'Teka' && app.DisplayVersion === version,
)
check('it is only for this user', (await listed('HKLM')).length === 0)
const names = await until('the shortcuts', async () => {
  const found = await shortcuts()
  return found.length === 2 && found
})
check(
  'both shortcuts carry the name for notifications',
  names.every((name) => name === 'io.github.gxddvn.teka'),
)
check(
  'the licences of the libraries are there',
  existsSync(join(folder, 'resources/third-party.txt')),
)

const words = await open(program)
check('the installed Teka opens', /my\.telegram\.org/.test(words))
check('it speaks about Windows', !/Mac|Finder/.test(words))

await asUser(`"${setup}" /S`)
await until('the open Teka to be closed for the update', async () => !(await isOpen()))
await until('the update', async () => existsSync(program) && (await listed('HKCU')).length === 1)
// The installer is still writing for a moment after the program itself is there.
await until('the installer to end', async () => {
  const command = `@(Get-Process | Where-Object Path -eq $env:SETUP).Count`
  return (await runPowerShell(command, { env: { SETUP: setup } })).trim() === '0'
})
check('the updated Teka opens', /my\.telegram\.org/.test(await open(program)))

const uninstaller = (await readdir(folder)).find((name) => name.startsWith('Uninstall'))
await asUser(`"${join(folder, uninstaller ?? '')}" /S`)
await until('the removal', async () => !existsSync(program) && (await listed('HKCU')).length === 0)
check('the open Teka is closed', !(await isOpen()))
check('the shortcuts are gone', (await shortcuts()).length === 0)
check('the sign-in stays', (await readFile(kept, 'utf8')) === 'the sign-in')
process.exit(0)
