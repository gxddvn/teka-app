import { app, BrowserWindow } from 'electron'
import { texts } from '../shared/texts'
import { createMainWindow } from './window'

app.setName(texts.appName)

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('activate', () => {
  if (app.isReady() && BrowserWindow.getAllWindows().length === 0) void createMainWindow()
})

// Not a top-level await: Electron fires `ready` only after this module has finished loading.
void app.whenReady().then(() => createMainWindow())
