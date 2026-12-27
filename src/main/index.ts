import { launch } from './launch'
import { existsSync } from 'node:fs'
import { statfs } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeTheme,
  Notification,
  powerMonitor,
  powerSaveBlocker,
  safeStorage,
  session,
  shell,
} from 'electron'
import { DONE_FOLDER } from '../core/names'
import { openStateDb } from '../core/state-db'
import { UploadJournal } from '../core/upload-journal'
import { uploadRules } from '../core/upload-rules'
import { LANGUAGES } from '../shared/language'
import { TEXTS, type StopQuestion } from '../shared/texts'
import { AccountService } from './account-service'
import { AppKeyStore } from './app-key'
import { ChatService } from './chat-service'
import { CloseGuard } from './close-guard'
import { macCloudFiles } from './cloud-files'
import { windowsCloudFiles } from './windows-cloud-files'
import { FolderService } from './folder-service'
import {
  noArgs,
  oneAbsolutePath,
  integerAndFlag,
  oneInteger,
  oneLanguage,
  oneText,
  registerIpc,
  sendToWindows,
  twoTexts,
} from './ipc'
import { LanguageService } from './language-service'
import { LogFile } from './log-file'
import { menuTemplate } from './menu'
import { makePhotoPreview } from './photo-preview'
import { SecretFile, type Cipher } from './secret-file'
import { denyPermissions, isAppPage, lockNavigation } from './security'
import { SettingsStore } from './settings'
import { StateLog } from './state-log'
import type { Connect } from './telegram/connection'
import { connectToTelegram } from './telegram/mtcute-connection'
import { UnpackRecordFile } from './unpack-record'
import { makeVideoThumbnail } from './video-thumbnail'
import { createMainWindow } from './window'
import { WorkService } from './work-service'
import { WorkWatch, type OwnerMessage } from './work-watch'

/** The same in every language. */
const { appName } = TEXTS.en
app.setName(appName)
// The window is always light, so the system dialogs over it are light too.
nativeTheme.themeSource = 'light'

// electron-vite sets the variable only for `pnpm dev`; a built app always loads its own file.
const devServerUrl = app.isPackaged ? undefined : process.env['ELECTRON_RENDERER_URL']
const appUrl = devServerUrl
  ? new URL('/', devServerUrl).href
  : pathToFileURL(join(import.meta.dirname, '../renderer/index.html')).href

app.on('web-contents-created', (_event, contents) => {
  lockNavigation(contents, appUrl, (url) => void shell.openExternal(url))
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('activate', () => {
  if (app.isReady() && BrowserWindow.getAllWindows().length === 0) showWindow()
})

// `pnpm dev:demo`: the whole app with a made-up Telegram. Not a part of the built app.
const demo = import.meta.env.DEV && launch.isDemo ? (await import('./demo')).startDemo() : null

// `pnpm probe`: a few test messages to the real Telegram. Not a part of the built app either.
const probe = import.meta.env.DEV && launch.isProbe ? (await import('./probe')).startProbe : null

// Two copies would clear up each other's unpacked files.
if (!app.requestSingleInstanceLock()) app.exit()
app.on('second-instance', showWindow)

const dataFile = (name: string) => join(app.getPath('userData'), name)

const log = new LogFile(dataFile('logs'), {
  ...(app.isPackaged ? {} : { echo: (line) => console.info(line) }),
})
const stateLog = new StateLog(log)
log.note(`Teka ${app.getVersion()} has started, macOS ${process.getSystemVersion()}`)
process.on('uncaughtExceptionMonitor', (error) => log.problem('Nobody caught an error', error))
process.on('unhandledRejection', (error) => log.problem('Nobody waited for an error', error))
app.on('render-process-gone', (_event, _contents, { reason }) =>
  log.note(`The window has crashed: ${reason}`),
)

const cipher: Cipher = {
  isAvailable: () => safeStorage.isAsyncEncryptionAvailable(),
  encrypt: (text) => safeStorage.encryptStringAsync(text),
  decrypt: async (data) => {
    const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(data)
    return { text: result, isOutdated: shouldReEncrypt }
  },
}

const settingsFile = dataFile('settings.json')
const keyFile = dataFile('telegram-key.bin')
const settings = new SettingsStore(settingsFile)

const language = new LanguageService({
  settings,
  isSetUp: () => existsSync(settingsFile) || existsSync(keyFile),
  systemLanguages: () => app.getPreferredSystemLanguages(),
  onChange: (texts) =>
    Menu.setApplicationMenu(Menu.buildFromTemplate(menuTemplate(texts, !app.isPackaged))),
  log,
})

const folders = new FolderService({ settings, pickFolder })

const connect: Connect = (key, savedSession) =>
  connectToTelegram(key, savedSession, {
    appVersion: app.getVersion(),
    systemVersion: `macOS ${process.getSystemVersion()}`,
  })

const account = new AccountService({
  keys: new AppKeyStore(new SecretFile(keyFile, cipher)),
  session: new SecretFile(dataFile('telegram-session.bin'), cipher),
  connect: demo?.connect ?? connect,
  onChange: (state) => {
    stateLog.account(state)
    sendToWindows(BrowserWindow.getAllWindows(), 'account:changed', state)
  },
  log,
})

const chats = new ChatService({ account, settings, log })

const tempRoot = app.getPath('temp')

/** Telegram watches accounts in unofficial apps, so a calm pace is worth more than speed. */
const MESSAGE_GAP_MS = 1000

/** Only the newest one matters. Kept here, or a click on it would find nobody. */
let notification: Notification | null = null

/** Opened when it is needed for the first time; a failure is tried again. */
let journal: UploadJournal | null = null

const watch = new WorkWatch({
  keepAwake: () => {
    // The screen may go dark: only the Mac itself has to stay awake.
    const id = powerSaveBlocker.start('prevent-app-suspension')
    return () => void powerSaveBlocker.stop(id)
  },
  isWatched: () => BrowserWindow.getFocusedWindow() !== null,
  // The first look at notifications makes macOS ask the owner, once, whether Teka may show them.
  // Asked only at the end of the work, the question would hide the first notification.
  prepareToNotify: () => void Notification.isSupported(),
  notify: showNotification,
  texts: () => language.texts(),
})

const work = new WorkService({
  account,
  currentFolder: () => folders.last(),
  rules: () => {
    const state = account.state()
    return uploadRules({ premium: state.step === 'signed-in' && state.isPremium })
  },
  freeSpace: async (path) => {
    const { bavail, bsize } = await statfs(path)
    const free = bavail * bsize
    return demo?.freeSpace(free) ?? free
  },
  cloud: process.platform === 'win32' ? windowsCloudFiles() : macCloudFiles(),
  record: new UnpackRecordFile(dataFile('unpacked.json')),
  journal: () => (journal ??= new UploadJournal(openStateDb(dataFile('state.db')))),
  makePreview: async (path, signal) => {
    if (process.platform !== 'win32') return makePhotoPreview(path, tempRoot, signal)
    // The app for a Mac does not have these libraries at all.
    const { makePhotoPreviewOnWindows } = await import('./photo-preview-windows')
    return makePhotoPreviewOnWindows(path, signal)
  },
  makeThumbnail: makeVideoThumbnail,
  // The owner may have changed the language after an attempt that got through without an answer.
  describeParts: (file) => ({
    text: language.texts().inTopic.parts(file),
    variants: LANGUAGES.map((name) => TEXTS[name].inTopic.parts(file)),
  }),
  messageGap: MESSAGE_GAP_MS,
  onChange: (state) => {
    stateLog.work(state)
    watch.follow(state)
    sendToWindows(BrowserWindow.getAllWindows(), 'work:changed', state)
  },
  log,
})

const closeGuard = new CloseGuard({
  isIdle: () => work.isIdle(),
  isMoving: () => work.isMoving(),
  confirm: () => ask(language.texts().moving.closing),
  stop: () => work.stop(),
  quit: () => app.quit(),
})
app.on('before-quit', () => closeGuard.beforeQuit())
// Every window is closed and the work has stopped.
app.on('will-quit', () => journal?.close())

registerIpc(
  ipcMain,
  {
    'app:info': { parse: noArgs, handle: () => ({ version: app.getVersion() }) },
    'app:show-log': { parse: noArgs, handle: () => shell.showItemInFolder(log.path) },
    'app:language': { parse: noArgs, handle: () => language.current() },
    'app:set-language': { parse: oneLanguage, handle: (name) => language.change(name) },
    'folder:choose': { parse: noArgs, handle: () => folders.choose() },
    'folder:open': { parse: oneAbsolutePath, handle: (path) => folders.open(path) },
    'folder:last': { parse: noArgs, handle: () => folders.last() },
    'account:state': { parse: noArgs, handle: () => account.state() },
    'account:save-key': { parse: twoTexts, handle: (id, hash) => account.saveKey(id, hash) },
    'account:change-key': { parse: noArgs, handle: () => account.changeKey() },
    // The sign-in lasts until the phone scans the code, so nobody waits for its end.
    'account:sign-in': { parse: noArgs, handle: () => void account.signIn() },
    'account:cancel-sign-in': { parse: noArgs, handle: () => account.cancelSignIn() },
    'account:send-password': { parse: oneText, handle: (text) => account.sendPassword(text) },
    'account:sign-out': { parse: noArgs, handle: () => account.signOut() },
    'chat:list': { parse: noArgs, handle: () => chats.list() },
    'chat:select': { parse: oneInteger, handle: (chatId) => chats.select(chatId) },
    'chat:selected': { parse: noArgs, handle: () => chats.selected() },
    'chat:topics': { parse: oneInteger, handle: (chatId) => chats.topics(chatId) },
    'work:state': { parse: noArgs, handle: () => work.state() },
    'work:prepare': { parse: oneInteger, handle: (chatId) => work.prepare(chatId) },
    'work:prepare-again': { parse: noArgs, handle: () => work.prepareAgain() },
    'work:go-on': { parse: noArgs, handle: () => work.goOn() },
    'work:unfinished': { parse: noArgs, handle: () => work.unfinished() },
    'work:cancel': { parse: noArgs, handle: () => work.cancel() },
    'work:begin': {
      parse: integerAndFlag,
      handle: (chatId, isAgain) => work.begin(chatId, isAgain),
    },
    'work:pause': { parse: noArgs, handle: () => work.pause() },
    'work:resume': { parse: noArgs, handle: () => work.resume() },
    'work:abandon': {
      parse: noArgs,
      handle: () => work.abandon(() => ask(language.texts().moving.cancelling)),
    },
    'work:retry': { parse: noArgs, handle: () => work.retry() },
    'work:show-folder': { parse: noArgs, handle: showWorkFolder },
    'work:topic-files': { parse: oneInteger, handle: (topicId) => work.topicFiles(topicId) },
  },
  (event) =>
    event.senderFrame !== null &&
    event.senderFrame === event.sender.mainFrame &&
    isAppPage(event.senderFrame.url, appUrl),
)

// Not a top-level await: Electron fires `ready` only after this module has finished loading.
void app.whenReady().then(async () => {
  if (probe) {
    await probe(connect, cipher).catch((error: unknown) => console.error('probe:', error))
    return app.exit()
  }
  denyPermissions(session.defaultSession)
  powerMonitor.on('suspend', () => log.note('The Mac falls asleep'))
  powerMonitor.on('resume', () => log.note('The Mac has woken up'))
  void language.start()
  work.start()
  // The Keychain answers only after the app is ready.
  void account.start()
  await createMainWindow(appName, appUrl, closeGuard)
})

/** Brings the only window to the front, wherever it is, or makes a new one. */
function showWindow(): void {
  const [window] = BrowserWindow.getAllWindows()
  if (!window) return void createMainWindow(appName, appUrl, closeGuard)
  if (window.isMinimized()) window.restore()
  window.show()
  app.focus({ steal: true })
}

function showNotification(message: OwnerMessage): void {
  notification?.close()
  notification = new Notification(message)
  notification.on('click', showWindow)
  notification.on('failed', () => log.note('macOS has not shown the notification'))
  notification.show()
}

/** Finder opens the folder with `_done` marked in it. The window never names a path itself. */
function showWorkFolder(): void {
  const root = work.root()
  if (root === null) return
  const done = join(root, DONE_FOLDER)
  // Nothing may have left yet, and Finder is silent about what is not there.
  if (existsSync(done)) shell.showItemInFolder(done)
  else void shell.openPath(root)
}

/** A question about the sending that goes on; true when the owner wants to stop it. */
async function ask({ question, detail, keep, stop }: StopQuestion): Promise<boolean> {
  const options: Electron.MessageBoxOptions = {
    type: 'warning',
    message: question,
    detail,
    buttons: [keep, stop],
    defaultId: 0,
    cancelId: 0,
  }
  const [window] = BrowserWindow.getAllWindows()
  const { response } = await (window
    ? dialog.showMessageBox(window, options)
    : dialog.showMessageBox(options))
  return response === 1
}

async function pickFolder(startIn: string | null): Promise<string | null> {
  const { folder } = language.texts()
  const options: Electron.OpenDialogOptions = {
    message: folder.dialogMessage,
    buttonLabel: folder.dialogButton,
    properties: ['openDirectory'],
    ...(startIn === null ? {} : { defaultPath: startIn }),
  }
  const window = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
  const { canceled, filePaths } = await (window
    ? dialog.showOpenDialog(window, options)
    : dialog.showOpenDialog(options))
  return canceled ? null : (filePaths[0] ?? null)
}
