import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, dialog, ipcMain, session, shell } from 'electron'
import { uploadRules } from '../core/upload-rules'
import { texts } from '../shared/texts'
import { FolderService } from './folder-service'
import { noArgs, oneAbsolutePath, registerIpc } from './ipc'
import { PlanService } from './plan-service'
import { denyPermissions, isAppPage, lockNavigation } from './security'
import { SettingsStore } from './settings'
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
  if (app.isReady() && BrowserWindow.getAllWindows().length === 0) void createMainWindow(appUrl)
})

const folders = new FolderService({
  settings: new SettingsStore(join(app.getPath('userData'), 'settings.json')),
  pickFolder,
})

const plans = new PlanService({ currentFolder: () => folders.last(), rules: () => uploadRules() })

registerIpc(
  ipcMain,
  {
    'app:info': { parse: noArgs, handle: () => ({ version: app.getVersion() }) },
    'folder:choose': { parse: noArgs, handle: () => folders.choose() },
    'folder:open': { parse: oneAbsolutePath, handle: (path) => folders.open(path) },
    'folder:last': { parse: noArgs, handle: () => folders.last() },
    'plan:build': { parse: noArgs, handle: () => plans.build() },
  },
  (event) =>
    event.senderFrame !== null &&
    event.senderFrame === event.sender.mainFrame &&
    isAppPage(event.senderFrame.url, appUrl),
)

// Not a top-level await: Electron fires `ready` only after this module has finished loading.
void app.whenReady().then(() => {
  denyPermissions(session.defaultSession)
  return createMainWindow(appUrl)
})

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
