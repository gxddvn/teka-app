import { join } from 'node:path'
import { BrowserWindow } from 'electron'
import { texts } from '../shared/texts'
import type { CloseGuard } from './close-guard'
import { SECURE_WEB_PREFERENCES } from './security'

export async function createMainWindow(appUrl: string, guard: CloseGuard): Promise<BrowserWindow> {
  const window = new BrowserWindow({
    title: texts.appName,
    width: 1080,
    height: 740,
    minWidth: 800,
    minHeight: 560,
    titleBarStyle: 'hiddenInset',
    backgroundColor: '#a9ddf0',
    show: false,
    webPreferences: {
      ...SECURE_WEB_PREFERENCES,
      preload: join(import.meta.dirname, '../preload/index.cjs'),
    },
  })
  window.on('close', (event) => void guard.onClose(event, window))
  window.once('ready-to-show', () => window.show())
  await window.loadURL(appUrl)
  return window
}
