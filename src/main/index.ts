import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, dialog, ipcMain, safeStorage, session, shell } from 'electron'
import { uploadRules } from '../core/upload-rules'
import { texts } from '../shared/texts'
import { AccountService } from './account-service'
import { AppKeyStore } from './app-key'
import { ChatService } from './chat-service'
import { CloseGuard } from './close-guard'
import { FolderService } from './folder-service'
import {
  noArgs,
  oneAbsolutePath,
  oneInteger,
  oneText,
  registerIpc,
  sendToWindows,
  twoTexts,
} from './ipc'
import { makePhotoPreview } from './photo-preview'
import { PlanService } from './plan-service'
import { SecretFile, type Cipher } from './secret-file'
import { denyPermissions, isAppPage, lockNavigation } from './security'
import { SettingsStore } from './settings'
import type { Connect } from './telegram/connection'
import { connectToTelegram } from './telegram/mtcute-connection'
import { UploadService } from './upload-service'
import { makeVideoThumbnail } from './video-thumbnail'
import { createMainWindow } from './window'

app.setName(texts.appName)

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
  if (app.isReady() && BrowserWindow.getAllWindows().length === 0)
    void createMainWindow(appUrl, closeGuard)
})

// `pnpm dev:demo`: the whole app with a made-up Telegram. Not a part of the built app.
const demo =
  import.meta.env.DEV && process.env['TEKA_DEMO'] ? (await import('./demo')).startDemo() : null

const dataFile = (name: string) => join(app.getPath('userData'), name)

const cipher: Cipher = {
  isAvailable: () => safeStorage.isAsyncEncryptionAvailable(),
  encrypt: (text) => safeStorage.encryptStringAsync(text),
  decrypt: async (data) => {
    const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(data)
    return { text: result, isOutdated: shouldReEncrypt }
  },
}

const settings = new SettingsStore(dataFile('settings.json'))

const folders = new FolderService({ settings, pickFolder })

const plans = new PlanService({
  currentFolder: () => folders.last(),
  rules: () => {
    const state = account.state()
    return uploadRules({ premium: state.step === 'signed-in' && state.isPremium })
  },
})

const connect: Connect = (key, savedSession) =>
  connectToTelegram(key, savedSession, {
    appVersion: app.getVersion(),
    systemVersion: `macOS ${process.getSystemVersion()}`,
  })

const account = new AccountService({
  keys: new AppKeyStore(new SecretFile(dataFile('telegram-key.bin'), cipher)),
  session: new SecretFile(dataFile('telegram-session.bin'), cipher),
  connect: demo?.connect ?? connect,
  onChange: (state) => sendToWindows(BrowserWindow.getAllWindows(), 'account:changed', state),
})

const chats = new ChatService({ account, settings })

const tempRoot = app.getPath('temp')

const uploads = new UploadService({
  account,
  shownPlan: () => plans.shown(),
  tempRoot,
  makePreview: (path, signal) => makePhotoPreview(path, tempRoot, signal),
  makeThumbnail: makeVideoThumbnail,
  onChange: (state) => sendToWindows(BrowserWindow.getAllWindows(), 'upload:changed', state),
  log: (line) => console.info(line),
})

const closeGuard = new CloseGuard({
  isBusy: () => uploads.isRunning(),
  confirm: confirmClose,
  stop: () => uploads.stop(),
  quit: () => app.quit(),
})
app.on('before-quit', () => closeGuard.beforeQuit())

registerIpc(
  ipcMain,
  {
    'app:info': { parse: noArgs, handle: () => ({ version: app.getVersion() }) },
    'folder:choose': { parse: noArgs, handle: () => folders.choose() },
    'folder:open': { parse: oneAbsolutePath, handle: (path) => folders.open(path) },
    'folder:last': { parse: noArgs, handle: () => folders.last() },
    'plan:build': { parse: noArgs, handle: () => plans.build() },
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
    'upload:state': { parse: noArgs, handle: () => uploads.state() },
    'upload:start': { parse: oneInteger, handle: (chatId) => uploads.start(chatId) },
    'upload:close-report': { parse: noArgs, handle: () => uploads.closeReport() },
  },
  (event) =>
    event.senderFrame !== null &&
    event.senderFrame === event.sender.mainFrame &&
    isAppPage(event.senderFrame.url, appUrl),
)

// Not a top-level await: Electron fires `ready` only after this module has finished loading.
void app.whenReady().then(() => {
  denyPermissions(session.defaultSession)
  // The Keychain answers only after the app is ready.
  void account.start()
  return createMainWindow(appUrl, closeGuard)
})

async function confirmClose(): Promise<boolean> {
  const { question, detail, keep, close } = texts.upload.closing
  const options: Electron.MessageBoxOptions = {
    type: 'warning',
    message: question,
    detail,
    buttons: [keep, close],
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
  const options: Electron.OpenDialogOptions = {
    message: texts.folder.dialogMessage,
    buttonLabel: texts.folder.dialogButton,
    properties: ['openDirectory'],
    ...(startIn === null ? {} : { defaultPath: startIn }),
  }
  const window = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
  const { canceled, filePaths } = await (window
    ? dialog.showOpenDialog(window, options)
    : dialog.showOpenDialog(options))
  return canceled ? null : (filePaths[0] ?? null)
}
