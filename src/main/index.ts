import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, ipcMain, session, shell } from 'electron'
import { texts } from '../shared/texts'
import { noArgs, registerIpc } from './ipc'
import { denyPermissions, isAppPage, lockNavigation } from './security'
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

registerIpc(
  ipcMain,
  {
    'app:info': { parse: noArgs, handle: () => ({ version: app.getVersion() }) },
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
